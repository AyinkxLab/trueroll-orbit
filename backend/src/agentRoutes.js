const crypto = require("node:crypto");
const express = require("express");
const { StrKey } = require("@stellar/stellar-sdk");
const { paymentMiddlewareFromConfig } = require("@x402/express");
const { HTTPFacilitatorClient } = require("@x402/core/server");
const { ExactStellarScheme } = require("@x402/stellar/exact/server");
const {
  buildPlaceBetXdr,
  payerFromPaymentHeader,
  randomSecret,
  sha256Hex32,
} = require("./agentTickets");

const TESTNET_USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const DEFAULT_MAX_WAGER_STROOPS = 1_000_000_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const agentConfigFromEnv = (env = process.env) => ({
  payTo: env.AGENT_X402_PAY_TO || "",
  price: env.X402_PRICE || "$0.01",
  network: env.X402_NETWORK || "stellar:testnet",
  facilitatorUrl: env.X402_FACILITATOR_URL || "https://www.x402.org/facilitator",
  tokenContractId: env.X402_TOKEN_CONTRACT || TESTNET_USDC,
  wagerMinStroops: Number(env.AGENT_MIN_WAGER_STROOPS) || 1_000_000,
  wagerMaxStroops: Number(env.AGENT_MAX_WAGER_STROOPS) || undefined,
  ttlMs: 86_400_000,
});

const AGENT_BET_TYPES = {
  exact: 0,
  low: 1,
  high: 2,
  sum: 3,
  coin: 4,
  war: 5,
  rps: 6,
  plinko: 7,
  wheel: 8,
  crash: 9,
  mines: 10,
  lotto: 11,
};

/** Validate the mode and guess pair the same way the contract does. */
function parseAgentGuess(mode, rawGuess) {
  const betType = AGENT_BET_TYPES[mode];
  if (betType === undefined) {
    return {
      error: `mode must be one of ${Object.keys(AGENT_BET_TYPES).join(", ")}`,
    };
  }
  if (mode === "low" || mode === "high" || mode === "plinko" || mode === "wheel") {
    return { betType, guess: 0 };
  }
  if (!/^\d+$/.test(String(rawGuess))) {
    return { error: "guess must be a non-negative integer" };
  }
  const guess = Number(rawGuess);
  const inRange = (min, max) => Number.isSafeInteger(guess) && guess >= min && guess <= max;
  switch (mode) {
    case "exact":
      return inRange(1, 6)
        ? { betType, guess }
        : { error: "guess must be an integer from 1 to 6" };
    case "sum":
      return inRange(2, 12)
        ? { betType, guess }
        : { error: "sum guess must be an integer from 2 to 12" };
    case "coin":
      return inRange(0, 1)
        ? { betType, guess }
        : { error: "coin guess must be 0 (heads) or 1 (tails)" };
    case "war":
      return inRange(0, 1)
        ? { betType, guess }
        : { error: "war guess must be 0 (lower) or 1 (higher)" };
    case "rps":
      return inRange(0, 2)
        ? { betType, guess }
        : { error: "rps guess must be 0 (rock), 1 (paper) or 2 (scissors)" };
    case "crash":
      return inRange(11, 100)
        ? { betType, guess }
        : { error: "crash guess must be a target multiplier in tenths from 11 to 100" };
    case "mines": {
      const tiles = [guess & 31, (guess >> 5) & 31, (guess >> 10) & 31];
      const valid =
        Number.isSafeInteger(guess) &&
        guess >= 0 &&
        guess <= 0x7fff &&
        tiles.every((t) => t < 25) &&
        new Set(tiles).size === 3;
      return valid
        ? { betType, guess }
        : { error: "mines guess must pack three distinct tiles (0-24) in 5-bit fields" };
    }
    case "lotto":
      return inRange(0, 99)
        ? { betType, guess }
        : { error: "lotto guess must be an integer from 0 to 99" };
    default:
      return { error: "unsupported mode" };
  }
}

function createAgentRouter({
  contractService,
  ticketStore,
  config = {},
  paymentMiddleware,
  buildPlaceBet = buildPlaceBetXdr,
} = {}) {
  const router = express.Router();
  const settings = { ...agentConfigFromEnv({}), ...config };
  const enabled = Boolean(settings.payTo);

  const maxWager = async () => {
    if (settings.wagerMaxStroops) return settings.wagerMaxStroops;
    if (typeof contractService.getMaxBet === "function") {
      const onChain = await contractService.getMaxBet().catch(() => null);
      if (Number.isFinite(onChain) && onChain > 0) return onChain;
    }
    return DEFAULT_MAX_WAGER_STROOPS;
  };

  let roundGate = (_req, _res, next) => next();
  if (enabled) {
    roundGate =
      paymentMiddleware ||
      paymentMiddlewareFromConfig(
        {
          "GET /round": {
            accepts: {
              scheme: "exact",
              price: settings.price,
              network: settings.network,
              payTo: settings.payTo,
            },
          },
        },
        new HTTPFacilitatorClient({ url: settings.facilitatorUrl }),
        [{ network: settings.network, server: new ExactStellarScheme() }],
      );
  }

  const issueRound = async (req, res) => {
    const { player, guess, wager, mode = "exact" } = req.query;
    if (!player || !StrKey.isValidEd25519PublicKey(String(player))) {
      return res.status(400).json({ error: "player must be a valid Stellar address" });
    }
    const parsed = parseAgentGuess(String(mode), guess);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const betType = parsed.betType;
    const guessValue = parsed.guess;
    if (!/^\d+$/.test(String(wager))) {
      return res.status(400).json({ error: "wager must be a positive integer amount of stroops" });
    }
    const wagerStroops = Number(wager);
    const upper = await maxWager();
    if (
      !Number.isSafeInteger(wagerStroops) ||
      wagerStroops < settings.wagerMinStroops ||
      wagerStroops > upper
    ) {
      return res.status(400).json({
        error: `wager must be between ${settings.wagerMinStroops} and ${upper} stroops`,
      });
    }

    const payer = payerFromPaymentHeader(
      req.get("payment-signature") || req.get("x-payment"),
      contractService.passphrase,
    );
    if (!payer) {
      return res.status(400).json({ error: "Could not determine the paying account" });
    }
    if (payer !== player) {
      return res.status(400).json({ error: "player must match the paying account" });
    }

    const secret = randomSecret();
    const commit = sha256Hex32(secret);
    const roundId = crypto.randomUUID();
    let placeBetXdr;
    try {
      placeBetXdr = await buildPlaceBet({
        contractService,
        player,
        guess: guessValue,
        betType,
        wagerStroops,
        commitHex: commit,
      });
    } catch (error) {
      console.error(
        JSON.stringify({ level: "error", route: "agent/round", roundId, message: error.message }),
      );
      return res.status(502).json({ error: "Could not prepare the bet transaction" });
    }

    const now = Date.now();
    const ticket = {
      roundId,
      player,
      mode: String(mode),
      betType,
      guess: guessValue,
      wager: wagerStroops,
      secret,
      commit,
      placeBetXdr,
      contractId: contractService.contractId,
      createdAt: now,
      expiresAt: now + settings.ttlMs,
    };
    try {
      await ticketStore.put(ticket);
      await ticketStore.addSummary({
        roundId,
        player,
        mode: ticket.mode,
        guess: ticket.guess,
        wager: ticket.wager,
        status: "ticket_issued",
        createdAt: now,
      });
    } catch (error) {
      console.error(
        JSON.stringify({ level: "error", route: "agent/round", roundId, message: error.message }),
      );
      return res.status(502).json({ error: "Could not store the round ticket" });
    }
    console.log(JSON.stringify({ level: "info", route: "agent/round", roundId, player }));
    return res.json({ ...ticket, revealArgs: { player, playerSecret: secret } });
  };

  router.get("/round", (req, res, next) => {
    if (!enabled) {
      return res.status(503).json({ error: "Agent Mode is not configured on this server" });
    }
    return roundGate(req, res, (error) => {
      if (error) return next(error);
      return issueRound(req, res).catch(next);
    });
  });

  router.get("/round/:id", async (req, res, next) => {
    if (!UUID_RE.test(req.params.id)) {
      return res.status(404).json({ error: "Round ticket not found or expired" });
    }
    try {
      const ticket = await ticketStore.get(req.params.id);
      if (!ticket) return res.status(404).json({ error: "Round ticket not found or expired" });
      return res.json({
        ...ticket,
        revealArgs: { player: ticket.player, playerSecret: ticket.secret },
      });
    } catch (error) {
      return next(error);
    }
  });

  router.get("/rounds", async (_req, res, next) => {
    try {
      res.json({ rounds: await ticketStore.listSummaries() });
    } catch (error) {
      next(error);
    }
  });

  router.get("/info", async (_req, res, next) => {
    try {
      res.json({
        enabled,
        price: settings.price,
        network: settings.network,
        tokenContractId: settings.tokenContractId,
        contractId: contractService.contractId || "",
        facilitatorUrl: settings.facilitatorUrl,
        wagerMinStroops: settings.wagerMinStroops,
        wagerMaxStroops: await maxWager(),
        rounds: await ticketStore.listSummaries(),
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = { createAgentRouter, agentConfigFromEnv };
