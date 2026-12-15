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
const {
  createKvTicketStore,
  createMemoryTicketStore,
  payerFromPaymentHeader,
  sha256Hex32,
} = require("../agentTickets");

const USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const ticket = (roundId, expiresAt = Date.now() + 60_000) => ({ roundId, expiresAt, secret: "aa" });

describe("agent ticket stores", () => {
  it("hashes a 32-byte secret with sha256", () => {
    const secret = "00".repeat(32);
    expect(sha256Hex32(secret)).toBe(
      "66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925",
    );
  });

  it("stores and fetches memory tickets", async () => {
    const store = createMemoryTicketStore();
    await store.put(ticket("a"));
    expect((await store.get("a")).roundId).toBe("a");
    expect(await store.get("missing")).toBeNull();
  });

  it("expires memory tickets", async () => {
    let now = 1000;
    const store = createMemoryTicketStore({ ttlMs: 100, now: () => now });
    await store.put(ticket("a", 1100));
    now = 1100;
    expect(await store.get("a")).toBeNull();
  });

  it("evicts the oldest memory ticket at capacity", async () => {
    const store = createMemoryTicketStore({ max: 2 });
    await store.put(ticket("a"));
    await store.put(ticket("b"));
    await store.put(ticket("c"));
    expect(await store.get("a")).toBeNull();
    expect(await store.get("c")).not.toBeNull();
  });

  it("keeps the newest 50 summaries first", async () => {
    const store = createMemoryTicketStore();
    for (let i = 0; i < 60; i += 1) await store.addSummary({ roundId: `r${i}` });
    const list = await store.listSummaries();
    expect(list).toHaveLength(50);
    expect(list[0].roundId).toBe("r59");
    expect(list[49].roundId).toBe("r10");
  });

  it("writes KV tickets with a 24h TTL and reads them back", async () => {
    const data = new Map();
    const kv = {
      put: jest.fn(async (key, value, opts) => data.set(key, { value, opts })),
      get: jest.fn(async (key) => data.get(key)?.value ?? null),
    };
    const store = createKvTicketStore(kv);
    await store.put(ticket("11111111-1111-1111-1111-111111111111"));
    expect(kv.put).toHaveBeenCalledWith(
      "agent:ticket:11111111-1111-1111-1111-111111111111",
      expect.any(String),
      { expirationTtl: 86_400 },
    );
    const found = await store.get("11111111-1111-1111-1111-111111111111");
    expect(found.roundId).toBe("11111111-1111-1111-1111-111111111111");
    expect(await store.get("not-a-uuid")).toBeNull();
    expect(await store.get("22222222-2222-2222-2222-222222222222")).toBeNull();
  });

  it("caps the KV feed at feedMax", async () => {
    const data = new Map();
    const kv = {
      put: async (key, value) => data.set(key, { value }),
      get: async (key) => data.get(key)?.value ?? null,
    };
    const store = createKvTicketStore(kv, { feedMax: 2 });
    await store.addSummary({ roundId: "a" });
    await store.addSummary({ roundId: "b" });
    await store.addSummary({ roundId: "c" });
    expect((await store.listSummaries()).map((s) => s.roundId)).toEqual(["c", "b"]);
  });
});

describe("payerFromPaymentHeader", () => {
  const payer = Keypair.random().publicKey();
  const buildHeader = (header) =>
    Buffer.from(JSON.stringify({ x402Version: 2, payload: { transaction: header } })).toString(
      "base64",
    );

  it("extracts the transfer sender from a payment transaction", () => {
    const tx = new TransactionBuilder(new Account(payer, "1"), {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        new Contract(USDC).call(
          "transfer",
          Address.fromString(payer).toScVal(),
          nativeToScVal("G" + "A".repeat(55)),
          nativeToScVal(10_000n, { type: "i128" }),
        ),
      )
      .setTimeout(0)
      .build();
    expect(payerFromPaymentHeader(buildHeader(tx.toXDR()), Networks.TESTNET)).toBe(payer);
  });

  it("returns null for missing or malformed headers", () => {
    expect(payerFromPaymentHeader(undefined, Networks.TESTNET)).toBeNull();
    expect(payerFromPaymentHeader("not-base64-json", Networks.TESTNET)).toBeNull();
    expect(payerFromPaymentHeader(buildHeader("garbage"), Networks.TESTNET)).toBeNull();
  });
});
