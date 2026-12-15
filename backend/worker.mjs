import http from "node:http";
import { handleAsNodeRequest } from "cloudflare:node";
import appModule from "./src/app.js";
import ticketsModule from "./src/agentTickets.js";

const { createApp } = appModule;
const { createKvTicketStore } = ticketsModule;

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
      });
      server = http.createServer(app);
      server.listen(PORT);
    }
    return handleAsNodeRequest(PORT, request);
  },

  // GitHub's cron on this repo doesn't fire reliably; dispatch the house bot ourselves.
  async scheduled(_controller, env) {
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
