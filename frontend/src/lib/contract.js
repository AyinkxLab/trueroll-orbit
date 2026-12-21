import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";

export const RPC_URL =
  import.meta.env.VITE_SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org";
export const NETWORK_PASSPHRASE =
  import.meta.env.VITE_NETWORK_PASSPHRASE || Networks.TESTNET;
export const CONTRACT_ID = import.meta.env.VITE_CONTRACT_ID || "";
export const STROOPS_PER_XLM = 10_000_000;

// A well-formed but unusable source account: read-only simulation never signs.
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export const server = new rpc.Server(RPC_URL, {
  allowHttp: RPC_URL.startsWith("http://"),
});

const contractId = () => {
  if (!CONTRACT_ID) {
    throw new Error(
      "VITE_CONTRACT_ID is not set. Copy .env.example to .env and fill it in.",
    );
  }
  return new Contract(CONTRACT_ID);
};

const u32 = (value) => nativeToScVal(value, { type: "u32" });
const u64 = (value) => nativeToScVal(BigInt(value), { type: "u64" });
const i128 = (value) => nativeToScVal(BigInt(value), { type: "i128" });
const bytes32 = (bytes) => xdr.ScVal.scvBytes(Uint8Array.from(bytes));

/** Run a read-only contract function through simulation. */
export async function readValue(func, params = []) {
  const tx = new TransactionBuilder(new Account(DUMMY_SOURCE, "0"), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contractId().call(func, ...params))
    .setTimeout(30)
    .build();

  const simulation = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(simulation)) {
    return undefined;
  }
  const retval = simulation.result?.retval;
  return retval ? scValToNative(retval) : undefined;
}

export async function getHouse() {
  return readValue("get_house");
}

export async function getJackpot(token = XLM_TOKEN_ID) {
  const value = await readValue("get_jackpot", [addressValue(token)]).catch(
    () => undefined,
  );
  return value === undefined ? 0 : Number(value);
}

export async function getHouseCommit() {
  const commit = await readValue("get_house_commit");
  return commit ? toHex(commit) : null;
}

export async function getStreak(player, token = XLM_TOKEN_ID) {
  const value = await readValue("get_streak", [
    addressValue(token),
    addressValue(player),
  ]).catch(() => undefined);
  return value === undefined ? 0 : Number(value);
}

export async function getGame(gameId) {
  const raw = await readValue("get_game", [u64(gameId)]);
  return raw ? normalizeGame(raw) : null;
}

export function normalizeGame(raw) {
  return {
    id: Number(raw.id),
    player: raw.player,
    betAmount: Number(raw.bet_amount),
    betType: Number(raw.bet_type ?? 0),
    playerGuess: Number(raw.player_guess),
    playerCommit: toHex(raw.player_commit),
    houseCommit: toHex(raw.house_commit),
    status: statusName(raw.status),
    roll: Number(raw.roll) || 0,
    rollTwo: Number(raw.roll_two ?? 0),
    payout: Number(raw.payout),
    createdAt: Number(raw.created_at),
    token: raw.token || "",
    picks: (raw.picks || []).map(Number),
    draws: (raw.draws || []).map(Number),
  };
}

export const XLM_TOKEN_ID = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
export const USDC_TOKEN_ID = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const isUsdcGame = (game) =>
  String(game?.token || "").startsWith(USDC_TOKEN_ID.slice(0, 12));

const STATUSES = [
  "WaitingForPlayerReveal",
  "WaitingForHouseReveal",
  "Settled",
  "Refunded",
];

// Soroban decodes unit enums as ["Settled"], older decoders returned an index.
export const statusName = (value) => {
  if (Array.isArray(value)) return value[0] ?? "Unknown";
  if (typeof value === "string") return value;
  return STATUSES[Number(value)] ?? `Unknown(${value})`;
};

export function toHex(value) {
  if (!value) return "";
  if (typeof value === "string") {
    return Array.from(new TextEncoder().encode(value))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  const bytes =
    value instanceof Uint8Array
      ? value
      : Array.isArray(value)
        ? Uint8Array.from(value)
        : Uint8Array.from(Object.values(value));
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomSecret() {
  const secret = new Uint8Array(32);
  crypto.getRandomValues(secret);
  return secret;
}

export async function commitHash(secret) {
  const digest = await crypto.subtle.digest("SHA-256", secret);
  return new Uint8Array(digest);
}

async function submit(func, params, address, signTransaction) {
  const account = await server.getAccount(address);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contractId().call(func, ...params))
    .setTimeout(60)
    .build();

  const prepared = await server.prepareTransaction(tx);
  const signedXdr = await signTransaction(prepared.toXDR(), {
    networkPassphrase: NETWORK_PASSPHRASE,
    address,
  });

  const signed = TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
  const sent = await server.sendTransaction(signed);
  if (sent.status === "ERROR") {
    throw new Error(`Transaction rejected: ${JSON.stringify(sent.errorResult ?? sent)}`);
  }

  // Poll quickly: the default poll waits 1s, 2s, 3s... between checks.
  for (let i = 0; i < 60; i += 1) {
    const result = await server.getTransaction(sent.hash);
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) return result;
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`Transaction failed (${sent.hash})`);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`Transaction not confirmed in time (${sent.hash})`);
}

export async function placeBet({
  address,
  amountStroops,
  guess,
  betType = 0,
  commit,
  signTransaction,
}) {
  const result = await submit(
    "place_bet",
    [
      addressValue(address),
      i128(amountStroops),
      u32(betType),
      u32(guess),
      bytes32(commit),
    ],
    address,
    signTransaction,
  );
  // A successful call returns the new game id.
  const retval = decodeScVal(result.returnValue);
  return retval ? Number(scValToNative(retval)) : null;
}

function decodeScVal(value) {
  if (!value) return undefined;
  return typeof value === "string" ? xdr.ScVal.fromXDR(value, "base64") : value;
}

export async function placeBetReveal({
  address,
  amountStroops,
  guess,
  betType = 0,
  secret,
  token = "xlm",
  picks = [],
  signTransaction,
}) {
  const lucky = betType === 13;
  const result = await submit(
    lucky
      ? token === "usdc"
        ? "place_bet_reveal_lucky_usdc"
        : "place_bet_reveal_lucky"
      : token === "usdc"
        ? "place_bet_reveal_usdc"
        : "place_bet_reveal",
    lucky
      ? [
          addressValue(address),
          i128(amountStroops),
          xdr.ScVal.scvVec(picks.map((pick) => u32(pick))),
          bytes32(secret),
        ]
      : [
          addressValue(address),
          i128(amountStroops),
          u32(betType),
          u32(guess),
          bytes32(secret),
        ],
    address,
    signTransaction,
  );
  const retval = decodeScVal(result.returnValue);
  return retval ? Number(scValToNative(retval)) : null;
}

export async function revealPlayer({ address, gameId, secret, signTransaction }) {
  return submit(
    "reveal_player",
    [addressValue(address), u64(gameId), bytes32(secret)],
    address,
    signTransaction,
  );
}

export async function refund({ address, gameId, signTransaction }) {
  return submit("refund", [addressValue(address), u64(gameId)], address, signTransaction);
}

export function addressValue(address) {
  return new Address(address).toScVal();
}

export const toStroops = (xlm) => Math.round(Number(xlm) * STROOPS_PER_XLM);
export const fromStroops = (stroops) => Number(stroops) / STROOPS_PER_XLM;
