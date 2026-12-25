const express = require("express");
const cors = require("cors");
const { createRateLimiter } = require("./rateLimit");
const { createRequestLogger } = require("./requestLogger");
const { createMemoryTicketStore } = require("./agentTickets");
const { createAgentRouter, agentConfigFromEnv } = require("./agentRoutes");

function createApp({ contract, rateLimit, log, tickets, agent, kv } = {}) {
  const { createLotteryRouter, drawIfDue } = require("./lottery");
  const service = contract || new (require("./services/contract"))();
  const app = express();

  // Read-only public API, so a fixed origin list beats a wildcard.
  const allowedOrigins = (
    process.env.CORS_ORIGIN ||
    "https://ayinkxlab.github.io,http://localhost:5173"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(createRequestLogger(log));
  app.use(cors({ origin: allowedOrigins }));
  app.use("/api", createRateLimiter(rateLimit));
  // No endpoint accepts a JSON body, and body-parser's iconv-lite dependency breaks Workers bundling.

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  app.get("/api/house", async (_req, res, next) => {
    try {
      const [house, commit, multiplier, jackpots] = await Promise.all([
        service.getHouse().catch(() => null),
        service.getHouseCommit().catch(() => null),
        service.getPayoutMultiplier().catch(() => 5),
        service.getJackpots
          ? service.getJackpots().catch(() => ({ xlm: 0, usdc: 0 }))
          : { xlm: 0, usdc: 0 },
      ]);
      res.json({
        house,
        houseCommit: commit,
        acceptingBets: Boolean(commit),
        payoutMultiplier: multiplier,
        jackpots,
        jackpotStroops: jackpots.xlm ?? 0,
        minBetStroops: 1_000_000,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/game/:id", async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Game id must be a positive integer" });
    }
    try {
      const game = await service.getGame(id);
      if (!game) return res.status(404).json({ error: "Game not found" });
      return res.json(game);
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/leaderboard", async (req, res, next) => {
    const token = req.query.token;
    if (token !== undefined && token !== "xlm" && token !== "usdc") {
      return res.status(400).json({ error: "token must be xlm or usdc" });
    }
    try {
      const leaders = service.getLeaderboard ? await service.getLeaderboard(50, token) : [];
      res.json({ leaders });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/stats", async (_req, res, next) => {
    try {
      res.json(await service.getStats());
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/history", async (req, res, next) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 25);
    try {
      res.json({ games: await service.getRecentGames(limit) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/settle", async (req, res, next) => {
    if (!process.env.HOUSE_SECRET) {
      return res.status(503).json({ error: "House settlement is not configured" });
    }
    // Public callers may only ask for one specific game. The full-history scan
    // and commitment rotation belong to the cron, not to unauthenticated traffic.
    const rawGameId = typeof req.query.gameId === "string" ? req.query.gameId : "";
    const gameId = /^[1-9]\d*$/.test(rawGameId) ? Number(rawGameId) : NaN;
    if (!Number.isSafeInteger(gameId)) {
      return res.status(400).json({ error: "gameId must be a positive integer" });
    }
    try {
      const { settleHouse } = require("./houseSettle");
      const result = await settleHouse({
        contractId: process.env.CONTRACT_ID,
        rpcUrl: process.env.STELLAR_RPC_URL,
        houseSecret: process.env.HOUSE_SECRET,
        gameId,
      });
      return res.json({ ok: true, ...result });
    } catch (error) {
      return next(error);
    }
  });

  app.use(
    "/api/agent",
    createAgentRouter({
      contractService: service,
      ticketStore: tickets || createMemoryTicketStore(),
      config: typeof agent === "object" ? agent : agentConfigFromEnv(),
    }),
  );

  app.use(
    "/api/lottery",
    createLotteryRouter({ kv: kv || null, houseSecret: process.env.HOUSE_SECRET }),
  );

  app.post("/api/lottery/draw", async (_req, res) => {
    try {
      await drawIfDue({ kv: kv || null, houseSecret: process.env.HOUSE_SECRET });
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "Endpoint not found" });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, _next) => {
    console.error(
      JSON.stringify({
        level: "error",
        requestId: req.id,
        method: req.method,
        path: req.path,
        status: 502,
        message: error.message,
      }),
    );
    res.status(502).json({ error: "The contract could not be read" });
  });

  return app;
}

module.exports = { createApp };
