const crypto = require("node:crypto");
const {
  Address,
  Contract,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
} = require("@stellar/stellar-sdk");

const TICKET_PREFIX = "agent:ticket:";
const FEED_KEY = "agent:feed";
const FEED_LIMIT = 50;

const sha256Hex32 = (secretHex) =>
  crypto.createHash("sha256").update(Buffer.from(secretHex, "hex")).digest("hex");

function createMemoryTicketStore({ ttlMs = 86_400_000, max = 1000, now = Date.now } = {}) {
  const tickets = new Map();
  let feed = [];

  const prune = () => {
    const current = now();
    for (const [id, ticket] of tickets) {
      if (current >= ticket.expiresAt) tickets.delete(id);
    }
  };

  return {
    async put(ticket) {
      prune();
      while (tickets.size >= max) {
        tickets.delete(tickets.keys().next().value);
      }
      tickets.set(ticket.roundId, ticket);
    },
    async get(roundId) {
      const ticket = tickets.get(roundId);
      if (!ticket) return null;
      if (now() >= ticket.expiresAt) {
        tickets.delete(roundId);
        return null;
      }
      return ticket;
    },
    async addSummary(summary) {
      feed = [summary, ...feed].slice(0, FEED_LIMIT);
    },
    async listSummaries() {
      return feed;
    },
  };
}

function createKvTicketStore(kv, { ttlSec = 86_400, feedMax = FEED_LIMIT, now = Date.now } = {}) {
  return {
    async put(ticket) {
      await kv.put(TICKET_PREFIX + ticket.roundId, JSON.stringify(ticket), {
        expirationTtl: ttlSec,
      });
    },
    async get(roundId) {
      if (!/^[0-9a-f-]{36}$/i.test(roundId)) return null;
      const raw = await kv.get(TICKET_PREFIX + roundId);
      if (!raw) return null;
      const ticket = JSON.parse(raw);
      return now() >= ticket.expiresAt ? null : ticket;
    },
    async addSummary(summary) {
      // shortcut: KV feed is read-modify-write, acceptable at demo traffic
      const current = await this.listSummaries();
      await kv.put(FEED_KEY, JSON.stringify([summary, ...current].slice(0, feedMax)));
    },
    async listSummaries() {
      const raw = await kv.get(FEED_KEY);
      return raw ? JSON.parse(raw) : [];
    },
  };
}

// The x402 payment payload carries the signed USDC transfer; its `from` argument is the payer.
function payerFromPaymentHeader(headerValue, networkPassphrase) {
  if (!headerValue) return null;
  try {
    const decoded = JSON.parse(Buffer.from(headerValue, "base64").toString("utf8"));
    const xdr = decoded?.payload?.transaction;
    if (typeof xdr !== "string") return null;
    const tx = new Transaction(xdr, networkPassphrase);
    for (const op of tx.operations) {
      if (op.type !== "invokeHostFunction") continue;
      // SDK 17 exposes invokeContract as a property; older builds exposed a method.
      const invoke =
        typeof op.func?.invokeContract === "function"
          ? op.func.invokeContract()
          : op.func?.invokeContract;
      const args = typeof invoke?.args === "function" ? invoke.args() : invoke?.args;
      const name = typeof invoke?.functionName === "function" ? invoke.functionName() : invoke?.functionName;
      if (!invoke || String(name) !== "transfer" || !Array.isArray(args) || args.length < 3) {
        continue;
      }
      const from = scValToNative(args[0]);
      if (typeof from === "string" && StrKey.isValidEd25519PublicKey(from)) return from;
    }
    return null;
  } catch {
    return null;
  }
}

async function buildPlaceBetXdr({
  contractService,
  player,
  guess,
  betType = 0,
  wagerStroops,
  commitHex,
}) {
  const account = await contractService.server.getAccount(player);
  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: contractService.passphrase,
  })
    .addOperation(
      new Contract(contractService.contractId).call(
        "place_bet",
        Address.fromString(player).toScVal(),
        nativeToScVal(BigInt(wagerStroops), { type: "i128" }),
        nativeToScVal(betType, { type: "u32" }),
        nativeToScVal(guess, { type: "u32" }),
        nativeToScVal(Buffer.from(commitHex, "hex"), { type: "bytes" }),
      ),
    )
    .setTimeout(60)
    .build();
  const prepared = await contractService.server.prepareTransaction(tx);
  return prepared.toXDR();
}

function randomSecret() {
  return crypto.randomBytes(32).toString("hex");
}

module.exports = {
  sha256Hex32,
  createMemoryTicketStore,
  createKvTicketStore,
  payerFromPaymentHeader,
  buildPlaceBetXdr,
  randomSecret,
};
