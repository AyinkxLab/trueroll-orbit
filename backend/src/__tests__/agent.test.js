const request = require("supertest");
const {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
} = require("@stellar/stellar-sdk");
const { createApp } = require("../app");
const { createAgentRouter } = require("../agentRoutes");
const { createMemoryTicketStore, sha256Hex32 } = require("../agentTickets");

const USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const PAY_TO = Keypair.random().publicKey();
const PLAYER = Keypair.random().publicKey();

const paymentHeader = (payer) => {
  const tx = new TransactionBuilder(new Account(payer, "1"), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      new Contract(USDC).call(
        "transfer",
        Address.fromString(payer).toScVal(),
        Address.fromString(PAY_TO).toScVal(),
        nativeToScVal(10_000n, { type: "i128" }),
      ),
    )
    .setTimeout(0)
    .build();
  return Buffer.from(
    JSON.stringify({ x402Version: 2, payload: { transaction: tx.toXDR() } }),
  ).toString("base64");
};

const fakeContract = () => ({
  contractId: "CCONTRACT",
  passphrase: Networks.TESTNET,
  getHouse: jest.fn().mockResolvedValue("GHOUSE"),
  getHouseCommit: jest.fn().mockResolvedValue("abcd"),
  getPayoutMultiplier: jest.fn().mockResolvedValue(5),
  getGame: jest.fn().mockResolvedValue(null),
  getRecentGames: jest.fn().mockResolvedValue([]),
  getStats: jest.fn().mockResolvedValue({}),
  getMaxBet: jest.fn().mockResolvedValue(5_000_000),
});

const makeApp = ({ buildPlaceBet, ticketStore, payTo = PAY_TO, log } = {}) => {
  const contract = fakeContract();
  const store = ticketStore || createMemoryTicketStore();
  const router = createAgentRouter({
    contractService: contract,
    ticketStore: store,
    config: { payTo, wagerMinStroops: 1_000_000, wagerMaxStroops: 5_000_000 },
    paymentMiddleware: (req, res, next) => next(),
    buildPlaceBet:
      buildPlaceBet || jest.fn().mockResolvedValue("AAAA-prepared-place-bet-xdr"),
  });
  const app = require("express")();
  app.use("/api/agent", router);
  app.use((error, _req, res, _next) => res.status(502).json({ error: error.message }));
  return { app, contract, store, log };
};

describe("Agent Mode API", () => {
  it("returns 503 when Agent Mode is not configured", async () => {
    const { app } = makeApp({ payTo: "" });
    const res = await request(app).get(
      `/api/agent/round?player=${PLAYER}&guess=3&wager=1000000`,
    );
    expect(res.status).toBe(503);
  });

  it("issues a valid ticket to the paying player", async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get(`/api/agent/round?player=${PLAYER}&guess=3&wager=1000000`)
      .set("PAYMENT-SIGNATURE", paymentHeader(PLAYER));
    expect(res.status).toBe(200);
    expect(res.body.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(res.body.commit).toBe(sha256Hex32(res.body.secret));
    expect(res.body.roundId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.body).toMatchObject({
      player: PLAYER,
      guess: 3,
      wager: 1_000_000,
      placeBetXdr: "AAAA-prepared-place-bet-xdr",
      contractId: "CCONTRACT",
      revealArgs: { player: PLAYER, playerSecret: res.body.secret },
    });
  });

  it.each([
    ["guess 0", "guess=0&wager=1000000"],
    ["guess 7", "guess=7&wager=1000000"],
    ["guess text", "guess=abc&wager=1000000"],
    ["wager below min", "guess=3&wager=999999"],
    ["wager above max", "guess=3&wager=5000001"],
    ["wager decimal", "guess=3&wager=1000000.5"],
  ])("rejects invalid round input: %s", async (_label, query) => {
    const { app } = makeApp();
    const res = await request(app)
      .get(`/api/agent/round?player=${PLAYER}&${query}`)
      .set("PAYMENT-SIGNATURE", paymentHeader(PLAYER));
    expect(res.status).toBe(400);
  });

  it("rejects an invalid player address", async () => {
    const { app } = makeApp();
    const res = await request(app)
      .get("/api/agent/round?player=GNOTVALID&guess=3&wager=1000000")
      .set("PAYMENT-SIGNATURE", paymentHeader(PLAYER));
    expect(res.status).toBe(400);
  });

  it("rejects a player that does not match the paying account", async () => {
    const other = Keypair.random().publicKey();
    const { app } = makeApp();
    const res = await request(app)
      .get(`/api/agent/round?player=${other}&guess=3&wager=1000000`)
      .set("PAYMENT-SIGNATURE", paymentHeader(PLAYER));
    expect(res.status).toBe(400);
  });

  it("rejects a request without a payment signature", async () => {
    const { app } = makeApp();
    const res = await request(app).get(
      `/api/agent/round?player=${PLAYER}&guess=3&wager=1000000`,
    );
    expect(res.status).toBe(400);
  });

  it("returns 502 without leaking the generated secret when simulation fails", async () => {
    const { app } = makeApp({
      buildPlaceBet: jest.fn().mockRejectedValue(new Error("simulation rejected")),
    });
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    const res = await request(app)
      .get(`/api/agent/round?player=${PLAYER}&guess=3&wager=1000000`)
      .set("PAYMENT-SIGNATURE", paymentHeader(PLAYER));
    spy.mockRestore();
    expect(res.status).toBe(502);
    expect(res.text).not.toMatch(/[0-9a-f]{64}/);
    expect(res.text).not.toContain("simulation rejected");
  });

  it("recovers a stored ticket and 404s for unknown or malformed ids", async () => {
    const { app } = makeApp();
    const issued = await request(app)
      .get(`/api/agent/round?player=${PLAYER}&guess=2&wager=1000000`)
      .set("PAYMENT-SIGNATURE", paymentHeader(PLAYER));
    const recovered = await request(app).get(`/api/agent/round/${issued.body.roundId}`);
    expect(recovered.status).toBe(200);
    expect(recovered.body).toEqual(issued.body);
    expect((await request(app).get(`/api/agent/round/${issued.body.roundId}`)).body.secret).toBe(
      issued.body.secret,
    );
    expect((await request(app).get("/api/agent/round/not-a-uuid")).status).toBe(404);
    expect(
      (await request(app).get("/api/agent/round/00000000-0000-0000-0000-000000000000")).status,
    ).toBe(404);
  });

  it("lists recent rounds and info without secrets", async () => {
    const { app } = makeApp();
    await request(app)
      .get(`/api/agent/round?player=${PLAYER}&guess=2&wager=1000000`)
      .set("PAYMENT-SIGNATURE", paymentHeader(PLAYER));
    const [rounds, info] = await Promise.all([
      request(app).get("/api/agent/rounds"),
      request(app).get("/api/agent/info"),
    ]);
    expect(rounds.status).toBe(200);
    expect(rounds.body.rounds).toHaveLength(1);
    expect(info.body).toMatchObject({
      enabled: true,
      price: "$0.01",
      network: "stellar:testnet",
      tokenContractId: USDC,
      contractId: "CCONTRACT",
      wagerMinStroops: 1_000_000,
      wagerMaxStroops: 5_000_000,
    });
    for (const body of [rounds.body, info.body]) {
      const text = JSON.stringify(body);
      expect(text).not.toContain("secret");
      expect(text).not.toContain("placeBetXdr");
    }
  });

  it("returns a 402 x402 challenge for unpaid requests", async () => {
    const express = require("express");
    const realRouter = createAgentRouter({
      contractService: fakeContract(),
      ticketStore: createMemoryTicketStore(),
      config: { payTo: PAY_TO },
    });
    const app = express();
    app.use("/api/agent", realRouter);
    const originalFetch = global.fetch;
    global.fetch = jest.fn(async (url) => {
      if (String(url).includes("/supported")) {
        return new Response(
          JSON.stringify({
            kinds: [
              {
                x402Version: 2,
                scheme: "exact",
                network: "stellar:testnet",
                extra: { areFeesSponsored: true },
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 200 });
    });
    try {
      const res = await request(app).get(
        `/api/agent/round?player=${PLAYER}&guess=3&wager=1000000`,
      );
      expect(res.status).toBe(402);
      const header = res.headers["payment-required"];
      expect(header).toBeTruthy();
      const required = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
      expect(required.accepts[0]).toMatchObject({
        scheme: "exact",
        network: "stellar:testnet",
        payTo: PAY_TO,
      });
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("mounts the agent router from createApp when configured", async () => {
    const app = createApp({
      contract: fakeContract(),
      tickets: createMemoryTicketStore(),
      agent: { payTo: "" },
    });
    const res = await request(app).get(
      `/api/agent/round?player=${PLAYER}&guess=3&wager=1000000`,
    );
    expect(res.status).toBe(503);
    expect((await request(app).get("/api/agent/info")).body.enabled).toBe(false);
  });
});
