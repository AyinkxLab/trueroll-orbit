const crypto = require("node:crypto");
const express = require("express");
const request = require("supertest");
const { Keypair } = require("@stellar/stellar-sdk");
const {
  createLotteryRouter,
  drawIfDue,
  pickWinner,
  memoryKv,
  ENTRY_STROOPS,
} = require("../lottery");

const DAY = "2026-12-25";
const BEFORE_CUTOFF = new Date("2026-12-25T10:00:00Z");
const AFTER_CUTOFF = new Date("2026-12-25T21:00:00Z");
const TX = "a".repeat(64);

const horizonStub = ({ memo = DAY, to }) => async (url) => {
  if (url.endsWith("/operations")) {
    return {
      ok: true,
      json: async () => ({
        records: [
          {
            type: "payment",
            asset_type: "native",
            from: to.player,
            to: to.house,
            amount: "1.0000000",
          },
        ],
      }),
    };
  }
  return {
    ok: true,
    json: async () => ({
      successful: true,
      source_account: to.player,
      memo: `dd:${memo}`,
    }),
  };
};

const lotteryApp = (options) => {
  const app = express();
  app.use("/api/lottery", createLotteryRouter(options));
  return app;
};

describe("Daily Draw entry verification", () => {
  it("rejects an entry that pays the spoofed house address instead of the real one", async () => {
    const house = Keypair.random();
    const player = Keypair.random();
    const fetchImpl = jest.fn(horizonStub({ to: { player: player.publicKey(), house: player.publicKey() } }));
    const app = lotteryApp({
      kv: memoryKv(),
      houseSecret: house.secret(),
      now: () => BEFORE_CUTOFF,
      fetchImpl,
    });

    // Attacker claims their own account is the house and pays themselves 1 XLM.
    const res = await request(app)
      .post(`/api/lottery/enter`)
      .query({ player: player.publicKey(), tx: TX, house: player.publicKey() });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/house account/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("accepts a payment to the real house account and rejects a second entry from the same wallet", async () => {
    const house = Keypair.random();
    const player = Keypair.random();
    const kv = memoryKv();
    const fetchImpl = jest.fn(
      horizonStub({ to: { player: player.publicKey(), house: house.publicKey() } }),
    );
    const app = lotteryApp({
      kv,
      houseSecret: house.secret(),
      now: () => BEFORE_CUTOFF,
      fetchImpl,
    });
    const query = { player: player.publicKey(), tx: TX, house: house.publicKey() };

    const first = await request(app).post("/api/lottery/enter").query(query);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ ok: true, day: DAY, entries: 1, potStroops: ENTRY_STROOPS });

    const second = await request(app).post("/api/lottery/enter").query(query);
    expect(second.status).toBe(409);
  });
});

describe("Daily Draw settlement", () => {
  it("derives the winner from the house secret and the draw day", () => {
    const entries = Array.from({ length: 50 }, (_, i) => `player-${i}`);
    const secret = "house-secret";
    const seed = crypto.createHash("sha256").update(`${secret}:${DAY}`).digest();
    const expected = entries[seed.readUInt32BE(0) % entries.length];

    expect(pickWinner(secret, DAY, entries)).toBe(expected);
    expect(pickWinner(secret, "2026-12-26", entries)).toBe(
      entries[
        crypto.createHash("sha256").update(`${secret}:2026-12-26`).digest().readUInt32BE(0) %
          entries.length
      ],
    );
  });

  it("does not record a due draw when the house key is not configured", async () => {
    const kv = memoryKv();
    await kv.put(`lottery:entries:${DAY}`, JSON.stringify(["GPLAYER1", "GPLAYER2", "GPLAYER3"]));
    const log = { error: jest.fn() };

    await drawIfDue({ kv, houseSecret: undefined, now: AFTER_CUTOFF, log });

    // A recorded-but-unpaid draw would make every later run skip the day.
    expect(await kv.get(`lottery:draw:${DAY}`)).toBeNull();
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/HOUSE_SECRET/));
  });
});

describe("Daily Draw configuration", () => {
  it("closes entries when the house key is missing or invalid", async () => {
    const player = Keypair.random().publicKey();
    const fetchImpl = jest.fn();
    for (const houseSecret of [undefined, "not-a-secret"]) {
      const app = lotteryApp({
        kv: memoryKv(),
        houseSecret,
        now: () => BEFORE_CUTOFF,
        fetchImpl,
      });
      const res = await request(app)
        .post("/api/lottery/enter")
        .query({ player, tx: TX, house: player });
      expect(res.status).toBe(503);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
