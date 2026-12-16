import http from "node:http";
import { handleAsNodeRequest } from "cloudflare:node";
import appModule from "./src/app.js";
import ticketsModule from "./src/agentTickets.js";
import houseModule from "./src/houseSettle.js";
import lotteryModule from "./src/lottery.js";

const { createApp } = appModule;
const { createKvTicketStore } = ticketsModule;
const { settleHouse } = houseModule;
const { drawIfDue } = lotteryModule;

const PORT = 8080;
let server;

function applyBindings(env) {
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === "string") process.env[key] = value;
  }
}

export default {
  async fetch(request, env) {
    if (!server) {
      applyBindings(env);
      const app = createApp({
        tickets: env.AGENT_KV ? createKvTicketStore(env.AGENT_KV) : undefined,
        kv: env.AGENT_KV || null,
      });
      server = http.createServer(app);
      server.listen(PORT);
    }
    return handleAsNodeRequest(PORT, request);
  },

  // Settle waiting games directly from the Worker every minute; fall back to
  // dispatching the GitHub house bot only when no house key is bound.
  async scheduled(_controller, env) {
    if (env.AGENT_KV) {
      try {
        await drawIfDue({ kv: env.AGENT_KV, houseSecret: env.HOUSE_SECRET });
      } catch (error) {
        console.error("lottery draw failed", error.message);
      }
    }
    if (env.HOUSE_SECRET && env.CONTRACT_ID) {
      try {
        const result = await settleHouse({
          contractId: env.CONTRACT_ID,
          rpcUrl: env.STELLAR_RPC_URL,
          houseSecret: env.HOUSE_SECRET,
        });
        console.log("house settle", JSON.stringify(result));
        return;
      } catch (error) {
        console.error("house settle failed", error.message);
      }
    }
    if (!env.GH_DISPATCH_TOKEN) return;
    const res = await fetch(
      "https://api.github.com/repos/AyinkxLab/trueroll-orbit/actions/workflows/house.yml/dispatches",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "trueroll-orbit-house-cron",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: "main" }),
      },
    );
    if (!res.ok) console.error("house dispatch failed", res.status);
  },
};
