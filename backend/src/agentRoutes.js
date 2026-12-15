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
    const betTypes = { exact: 0, low: 1, high: 2, sum: 3 };
    const betType = betTypes[String(mode)];
    if (betType === undefined) {
      return res.status(400).json({ error: "mode must be exact, low, high or sum" });
    }
    if (!player || !StrKey.isValidEd25519PublicKey(String(player))) {
      return res.status(400).json({ error: "player must be a valid Stellar address" });
    }
    if (betType === 0 && !/^[1-6]$/.test(String(guess))) {
      return res.status(400).json({ error: "guess must be an integer from 1 to 6" });
    }
    if (betType === 3 && (!/^\d+$/.test(String(guess)) || Number(guess) < 2 || Number(guess) > 12)) {
      return res.status(400).json({ error: "sum guess must be an integer from 2 to 12" });
    }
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
        guess: betType === 1 || betType === 2 ? 0 : Number(guess),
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
      guess: betType === 1 || betType === 2 ? 0 : Number(guess),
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
