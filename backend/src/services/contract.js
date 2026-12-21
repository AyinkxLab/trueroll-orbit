const {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  rpc,
} = require("@stellar/stellar-sdk");

// Read-only simulations never sign, so the source just needs a valid shape.
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const STATUSES = ["WaitingForPlayerReveal", "WaitingForHouseReveal", "Settled", "Refunded"];

// Soroban decodes unit enums as ["Settled"], older decoders returned an index.
const statusName = (value) => {
  if (Array.isArray(value)) return value[0] ?? "Unknown";
  if (typeof value === "string") return value;
  return STATUSES[Number(value)] ?? `Unknown(${value})`;
};

// Game.token stores the asset contract address; anything that is not the
// registered USDC token is an XLM bet.
const tokenKind = (game, usdcToken) =>
  usdcToken && game && game.token === usdcToken ? "usdc" : "xlm";

const toHex = (value) => {
  if (!value) return null;
  const bytes =
    value instanceof Uint8Array
      ? value
      : Array.isArray(value)
        ? Uint8Array.from(value)
        : Uint8Array.from(Object.values(value));
  return Buffer.from(bytes).toString("hex");
};

class ContractService {
  constructor(options = {}) {
    this.rpcUrl =
      options.rpcUrl || process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
    this.contractId = options.contractId || process.env.CONTRACT_ID || "";
    const network = options.network || process.env.STELLAR_NETWORK || "testnet";
    this.passphrase = network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
    this.server = options.server || new rpc.Server(this.rpcUrl, {
      allowHttp: this.rpcUrl.startsWith("http://"),
    });
  }

  contract() {
    if (!this.contractId) {
      throw new Error("CONTRACT_ID is not set, so the contract cannot be read");
    }
    return new Contract(this.contractId);
  }

  async read(func, params = []) {
    const tx = new TransactionBuilder(new Account(DUMMY_SOURCE, "0"), {
      fee: BASE_FEE,
      networkPassphrase: this.passphrase,
    })
      .addOperation(this.contract().call(func, ...params))
      .setTimeout(30)
      .build();

    const simulation = await this.server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(simulation)) return undefined;
    const retval = simulation.result?.retval;
    return retval ? scValToNative(retval) : undefined;
  }

  static normalizeGame(raw) {
    if (!raw) return null;
    return {
      id: Number(raw.id),
      player: raw.player,
      betAmount: Number(raw.bet_amount),
      betType: Number(raw.bet_type ?? 0),
      playerGuess: Number(raw.player_guess),
      playerCommit: toHex(raw.player_commit),
      houseCommit: toHex(raw.house_commit),
      status: statusName(raw.status),
      roll: Number(raw.roll),
      rollTwo: Number(raw.roll_two ?? 0),
      payout: Number(raw.payout),
      createdAt: Number(raw.created_at),
      token: raw.token || "",
      picks: (raw.picks || []).map(Number),
      draws: (raw.draws || []).map(Number),
    };
  }

  async getGame(gameId) {
    const raw = await this.read("get_game", [
      nativeToScVal(BigInt(gameId), { type: "u64" }),
    ]);
    return ContractService.normalizeGame(raw);
  }

  async getGameCount() {
    const count = await this.read("get_game_count");
    return Number(count ?? 0);
  }

  async getHouse() {
    return this.read("get_house");
  }

  async getHouseCommit() {
    const commit = await this.read("get_house_commit");
    return toHex(commit);
  }

  async getUsdcToken() {
    return this.read("get_usdc_token");
  }

  async getPayoutMultiplier() {
    const multiplier = await this.read("payout_multiplier");
    return Number(multiplier ?? 5);
  }

  // The contract keys jackpots by bet token, so each table has its own pot.
  async getJackpots() {
    const [xlmToken, usdcToken] = await Promise.all([
      this.read("get_token").catch(() => null),
      this.getUsdcToken().catch(() => null),
    ]);
    const jackpot = (token) =>
      token
        ? this.read("get_jackpot", [new Address(token).toScVal()])
            .then((value) => Number(value ?? 0))
            .catch(() => 0)
        : 0;
    const [xlm, usdc] = await Promise.all([jackpot(xlmToken), jackpot(usdcToken)]);
    return { xlm, usdc };
  }

  async getLeaderboard(limit = 50, token = null) {
    const [games, usdcToken] = await Promise.all([
      this.getRecentGames(limit),
      this.getUsdcToken().catch(() => null),
    ]);
    const want = token === "usdc" || token === "xlm" ? token : null;
    const players = new Map();
    for (const g of games) {
      if (g.status !== "Settled") continue;
      if (want && tokenKind(g, usdcToken) !== want) continue;
      const row = players.get(g.player) ?? {
        player: g.player,
        games: 0,
        wins: 0,
        wageredStroops: 0,
        payoutStroops: 0,
      };
      row.games += 1;
      row.wins += g.payout > 0 ? 1 : 0;
      row.wageredStroops += g.betAmount;
      row.payoutStroops += g.payout;
      players.set(g.player, row);
    }
    return [...players.values()]
      .map((r) => ({ ...r, profitStroops: r.payoutStroops - r.wageredStroops }))
      .sort((a, b) => b.profitStroops - a.profitStroops)
      .slice(0, 10);
  }

  async getMaxBet() {
    const value = await this.read("max_bet");
    return Number(value);
  }

  async getRecentGames(limit = 10) {
    const count = await this.getGameCount();
    const ids = [];
    for (let id = count; id > 0 && ids.length < limit; id -= 1) ids.push(id);
    const games = await Promise.all(
      ids.map((id) => this.getGame(id).catch(() => null)),
    );
    return games.filter(Boolean);
  }

  async getStats() {
    const [count, commit, recent, usdcToken] = await Promise.all([
      this.getGameCount(),
      this.getHouseCommit().catch(() => null),
      this.getRecentGames(25).catch(() => []),
      this.getUsdcToken().catch(() => null),
    ]);
    const settled = recent.filter((game) => game.status === "Settled");
    const volume = settled.reduce((total, game) => total + game.betAmount, 0);
    const paid = settled.reduce((total, game) => total + game.payout, 0);
    const bucket = (want) => {
      const rows = settled.filter((game) => tokenKind(game, usdcToken) === want);
      return {
        settledInSample: rows.length,
        volumeStroops: rows.reduce((total, game) => total + game.betAmount, 0),
        paidOutStroops: rows.reduce((total, game) => total + game.payout, 0),
      };
    };
    return {
      totalGames: count,
      sampledGames: recent.length,
      settledInSample: settled.length,
      volumeStroops: volume,
      paidOutStroops: paid,
      tokens: { xlm: bucket("xlm"), usdc: bucket("usdc") },
      houseCommit: commit,
      sampledAt: new Date().toISOString(),
    };
  }
}

module.exports = ContractService;
module.exports.ContractService = ContractService;
module.exports.statusName = statusName;
module.exports.toHex = toHex;
module.exports.tokenKind = tokenKind;
