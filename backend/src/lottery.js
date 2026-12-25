const crypto = require("node:crypto");
const express = require("express");

const ENTRY_STROOPS = 10_000_000; // 1 XLM
const HORIZON = () => process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";
const CUTOFF_HOUR_UTC = 20;

const dayKey = (date = new Date()) => date.toISOString().slice(0, 10);

const cutoffFor = (day) => new Date(`${day}T${String(CUTOFF_HOUR_UTC).padStart(2, "0")}:00:00Z`);

const nextDrawDay = (now) => {
  const day = dayKey(now);
  return now >= cutoffFor(day) ? dayKey(new Date(now.getTime() + 86400000)) : day;
};

function memoryKv() {
  const store = new Map();
  return {
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      store.set(key, value);
    },
  };
}

const readKey = async (kv, key, fallback) => {
  if (!kv) return fallback;
  const raw = await kv.get(key, "json");
  if (raw == null) return fallback;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  return raw;
};

const writeKey = async (kv, key, value) => {
  if (!kv) return;
  await kv.put(key, JSON.stringify(value));
};

// Daily seed: the day is hashed in so the winner order cannot be precomputed from one digest.
const SEED = (houseSecret, day) =>
  crypto.createHash("sha256").update(`${String(houseSecret || "demo")}:${day}`).digest();

async function verifyEntryTx({ player, txHash, day, house, fetchImpl }) {
  const res = await fetchImpl(`${HORIZON()}/transactions/${txHash}`);
  if (!res.ok) throw new Error("Transaction not found on testnet yet.");
  const tx = await res.json();
  if (!tx.successful) throw new Error("That transaction failed on-chain.");
  if (tx.source_account !== player) throw new Error("Transaction was not sent by this wallet.");
  if (!String(tx.memo || "").includes(day)) throw new Error(`Memo must contain the draw day ${day}.`);
  const opsRes = await fetchImpl(`${HORIZON()}/transactions/${txHash}/operations`);
  if (!opsRes.ok) throw new Error("Could not load transaction operations.");
  const { records = [] } = await opsRes.json();
  const paid = records.some(
    (op) =>
      op.type === "payment" &&
      op.asset_type === "native" &&
      op.from === player &&
      op.to === house &&
      Number(op.amount) >= 1,
  );
  if (!paid) throw new Error("Entry payment of 1 XLM to the house account was not found.");
}

const pickWinner = (houseSecret, day, entries) =>
  entries[SEED(houseSecret, day).readUInt32BE(0) % entries.length];

async function drawIfDue({ kv, houseSecret, now = new Date(), log = console, fetchImpl = fetch }) {
  const past = dayKey(new Date(now.getTime() - 86400000));
  const today = dayKey(now);
  for (const day of [past, today]) {
    if (now < cutoffFor(day)) continue;
    const drawKey = `lottery:draw:${day}`;
    const existing = await readKey(kv, drawKey, null);
    if (existing) continue;
    const entriesKey = `lottery:entries:${day}`;
    const entries = await readKey(kv, entriesKey, []);
    const payload = { day, entries, totalStroops: entries.length * ENTRY_STROOPS, drawnAt: now.toISOString() };
    if (entries.length === 0) {
      payload.winner = null;
      payload.txHash = null;
    } else {
      // Never record a draw we cannot pay: the record would make every later run skip it.
      if (!houseSecret) {
        log.error?.("lottery payout skipped: HOUSE_SECRET is not configured");
        continue;
      }
      const winner = pickWinner(houseSecret, day, entries);
      payload.winner = winner;
      const payout = Math.max(0, entries.length * ENTRY_STROOPS - ENTRY_STROOPS / 10); // 0.1 XLM fee reserve
      if (payout > 0) {
        try {
          const { Keypair, Horizon, TransactionBuilder, Networks, Asset, BASE_FEE } = require("@stellar/stellar-sdk");
          const server = new Horizon.Server(HORIZON());
          const house = Keypair.fromSecret(houseSecret);
          const account = await server.loadAccount(house.publicKey());
          const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
            .addOperation({
              type: "payment",
              destination: winner,
              asset: Asset.native(),
              amount: (payout / 10_000_000).toFixed(7),
            })
            .setTimeout(60)
            .build();
          tx.sign(house);
          const sent = await server.submitTransaction(tx);
          payload.txHash = sent.hash;
          payload.paidStroops = payout;
        } catch (error) {
          log.error?.("lottery payout failed", error.message);
          continue; // retry next minute
        }
      }
    }
    await writeKey(kv, drawKey, payload);
  }
}

function createLotteryRouter({ kv, houseSecret, now = () => new Date(), fetchImpl = fetch } = {}) {
  const router = express.Router();
  const store = kv || memoryKv();
  // The query's house address is only a hint. When the house key is configured,
  // the entry must pay the key's own account; otherwise anyone could point it at
  // themselves, pay 1 XLM to themselves and still enter the house-funded pot.
  const expectedHouse = (() => {
    if (!houseSecret) return null;
    try {
      const keypair = require("@stellar/stellar-sdk").Keypair.fromSecret(houseSecret);
      return keypair.publicKey();
    } catch {
      return null;
    }
  })();
  if (!expectedHouse) console.error("lottery: HOUSE_SECRET is missing or invalid; entries are closed");

  router.get("/", async (_req, res, next) => {
    try {
      await drawIfDue({ kv: store, houseSecret, now: now(), fetchImpl });
      const nowDate = now();
      const day = nextDrawDay(nowDate);
      const entries = await readKey(store, `lottery:entries:${day}`, []);
      const draws = [];
      for (let i = 0; i < 7; i += 1) {
        const d = dayKey(new Date(nowDate.getTime() - i * 86400000));
        const draw = await readKey(store, `lottery:draw:${d}`, null);
        if (draw) draws.push(draw);
      }
      res.json({
        day,
        cutoff: cutoffFor(day).toISOString(),
        entryStroops: ENTRY_STROOPS,
        entries,
        potStroops: entries.length * ENTRY_STROOPS,
        draws,
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/enter", async (req, res, next) => {
    try {
      const player = String(req.query.player || "");
      const txHash = String(req.query.tx || "");
      if (!/^G[A-Z2-7]{55}$/.test(player)) return res.status(400).json({ error: "Invalid player address." });
      if (!/^[0-9a-f]{64}$/i.test(txHash)) return res.status(400).json({ error: "Invalid transaction hash." });
      if (!expectedHouse) {
        return res.status(503).json({ error: "Daily Draw is not configured." });
      }
      const house = String(req.query.house || "");
      if (!/^G[A-Z2-7]{55}$/.test(house)) return res.status(400).json({ error: "House address is required." });
      if (house !== expectedHouse) {
        return res.status(400).json({ error: "Entry must be paid to the house account." });
      }
      const nowDate = now();
      const day = nextDrawDay(nowDate);
      const entriesKey = `lottery:entries:${day}`;
      const entries = await readKey(store, entriesKey, []);
      if (entries.includes(player)) return res.status(409).json({ error: "This wallet is already in today's draw." });
      const used = await readKey(store, `lottery:used:${txHash}`, false);
      if (used) return res.status(409).json({ error: "That transaction was already used." });
      await verifyEntryTx({ player, txHash, day, house, fetchImpl });
      await writeKey(store, `lottery:used:${txHash}`, true);
      entries.push(player);
      await writeKey(store, entriesKey, entries);
      res.json({ ok: true, day, entries: entries.length, potStroops: entries.length * ENTRY_STROOPS });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  return router;
}

module.exports = {
  createLotteryRouter,
  drawIfDue,
  pickWinner,
  memoryKv,
  ENTRY_STROOPS,
  nextDrawDay,
  dayKey,
};
