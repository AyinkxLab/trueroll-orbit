const DEFAULT_API_URL = "https://d67fb7f6-trueroll-orbit-api.olayinkaawal00.workers.dev";
const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";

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
  const guess = env.GUESS === undefined ? 4 : Number(env.GUESS);
  if (!Number.isInteger(guess) || guess < 1 || guess > 6) {
    throw new Error("GUESS must be an integer from 1 to 6");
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
    guess,
    wagerStroops,
    settleTimeoutMs,
  };
}

export function findGameId(games, player, commit) {
  if (!Array.isArray(games)) return null;
  const match = games.find((game) => game && game.player === player && game.playerCommit === commit);
  return match ? Number(match.id) : null;
}
