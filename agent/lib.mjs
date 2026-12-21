const DEFAULT_API_URL = "https://trueroll-orbit-api.ayinkx.workers.dev";
const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";

// Guesses the backend/contract accept per mode, used when GUESS is not set.
const MODE_DEFAULT_GUESS = {
  exact: 4,
  low: 0,
  high: 0,
  sum: 7,
  coin: 0,
  war: 1,
  rps: 0,
  plinko: 0,
  wheel: 0,
  crash: 20,
  mines: 0 | (1 << 5) | (2 << 10),
  lotto: 7,
};

export function parseAgentConfig(env = process.env) {
  const network = env.X402_NETWORK || "stellar:testnet";
  if (network !== "stellar:testnet") {
    throw new Error("Agent Mode is testnet only: X402_NETWORK must be stellar:testnet");
  }
  const secret = env.AGENT_SECRET || "";
  if (!/^S[A-Z2-7]{55}$/.test(secret)) {
    throw new Error("AGENT_SECRET must be a Stellar secret key (S...)");
  }
  const apiUrl = (env.API_URL || DEFAULT_API_URL).replace(/\/+$/, "");
  if (!/^https?:\/\//.test(apiUrl)) throw new Error("API_URL must be an http(s) URL");
  const rounds = env.ROUNDS === undefined ? 1 : Number(env.ROUNDS);
  if (!Number.isInteger(rounds) || rounds < 1) throw new Error("ROUNDS must be a positive integer");
  const modes = (env.MODES || env.MODE || "exact")
    .split(",")
    .map((mode) => mode.trim())
    .filter(Boolean);
  const known = Object.keys(MODE_DEFAULT_GUESS);
  if (modes.length === 0 || modes.some((mode) => !known.includes(mode))) {
    throw new Error(`MODES must be a comma list of ${known.join(", ")}`);
  }
  let guess;
  if (env.GUESS !== undefined) {
    guess = Number(env.GUESS);
    if (!Number.isInteger(guess) || guess < 0) throw new Error("GUESS must be a non-negative integer");
  }
  const wagerStroops =
    env.WAGER_STROOPS === undefined ? 1_000_000 : Number(env.WAGER_STROOPS);
  if (!Number.isInteger(wagerStroops) || wagerStroops < 1_000_000) {
    throw new Error("WAGER_STROOPS must be an integer of at least 1000000");
  }
  const settleTimeoutMs = env.SETTLE_TIMEOUT_MS === undefined ? 360_000 : Number(env.SETTLE_TIMEOUT_MS);
  if (!Number.isInteger(settleTimeoutMs) || settleTimeoutMs < 0) {
    throw new Error("SETTLE_TIMEOUT_MS must be a non-negative integer");
  }
  return {
    secret,
    apiUrl,
    rpcUrl: env.STELLAR_RPC_URL || DEFAULT_RPC_URL,
    network,
    rounds,
    modes,
    guessFor: (mode) => (guess === undefined ? MODE_DEFAULT_GUESS[mode] : guess),
    wagerStroops,
    settleTimeoutMs,
  };
}

export function findGameId(games, player, commit) {
  if (!Array.isArray(games)) return null;
  const match = games.find((game) => game && game.player === player && game.playerCommit === commit);
  return match ? Number(match.id) : null;
}
