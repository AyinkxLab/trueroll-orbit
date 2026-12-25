const crypto = require("node:crypto");
const {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  rpc,
  xdr,
} = require("@stellar/stellar-sdk");

const PASSPHRASE = Networks.TESTNET;
// Indexes are only consumed when a reveal rotates the commitment, so 20000 lasts
// far beyond demo traffic; hashing 0..MAX_INDEX each run is cheap.
const MAX_INDEX = 20000;
// Index 400 was the old cap. Its secret may already be public, so rotate off it
// even if no reveal happened in this run.
const LEGACY_EXHAUSTED_INDEX = 400;
const STATUSES = ["WaitingForPlayerReveal", "WaitingForHouseReveal", "Settled", "Refunded"];
const WAITING_FOR_HOUSE = 1;

const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest();

// Building the commit -> (index, secret) map is pure for a given HOUSE_SECRET, so
// keep it per isolate instead of re-hashing 20k indices on every public settle call.
let cachedSecrets = null;
function secretsFor(houseSecret) {
  if (cachedSecrets && cachedSecrets.houseSecret === houseSecret) return cachedSecrets.map;
  const secretFor = (index) => sha256(`${houseSecret}:${index}`);
  const map = new Map();
  for (let index = MAX_INDEX; index >= 0; index -= 1) {
    map.set(sha256(secretFor(index)).toString("hex"), { index, secret: secretFor(index) });
  }
  cachedSecrets = { houseSecret, map };
  return map;
}
const u64 = (value) => nativeToScVal(BigInt(value), { type: "u64" });
const bytes32 = (bytes) => xdr.ScVal.scvBytes(bytes);
const toHex = (value) => {
  if (!value) return null;
  const bytes =
    value instanceof Uint8Array
      ? value
      : Array.isArray(value)
        ? Uint8Array.from(value)
        : Uint8Array.from(Object.values(value));
  return Buffer.from(bytes).toString("hex");
};

/**
 * Decide whether a settle run must publish a fresh commitment. Rotation is only
 * needed when a secret was revealed, or once to move off the legacy index 400.
 * Throws when a needed rotation would exceed MAX_INDEX.
 */
function shouldRotateCommitment({
  revealed,
  currentIndex,
  maxIndex = MAX_INDEX,
  legacyExhaustedIndex = LEGACY_EXHAUSTED_INDEX,
}) {
  if (revealed === 0 && currentIndex !== legacyExhaustedIndex) return false;
  if (currentIndex >= maxIndex) {
    throw new Error("commitment index exhausted; raise MAX_INDEX");
  }
  return true;
}

/**
 * Reveals the house secret for every game waiting on it and rotates the
 * commitment. Safe to call from the Worker cron or a frontend trigger: the
 * function is idempotent and skips games another caller already settled.
 */
async function settleHouse({ contractId, rpcUrl, houseSecret, gameId, log = console } = {}) {
  if (!contractId) throw new Error("CONTRACT_ID is required");
  if (!houseSecret) throw new Error("HOUSE_SECRET is required");
  const server = new rpc.Server(rpcUrl || "https://soroban-testnet.stellar.org");
  const contract = new Contract(contractId);
  const keypair = Keypair.fromSecret(houseSecret);
  const house = new Address(keypair.publicKey()).toScVal();

  const simulate = async (func, params = []) => {
    const tx = new TransactionBuilder(
      new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0"),
      { fee: BASE_FEE, networkPassphrase: PASSPHRASE },
    )
      .addOperation(contract.call(func, ...params))
      .setTimeout(30)
      .build();
    const simulation = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(simulation)) return undefined;
    const retval = simulation.result?.retval;
    return retval ? scValToNative(retval) : undefined;
  };

  const submit = async (func, params = []) => {
    const account = await server.getAccount(keypair.publicKey());
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: PASSPHRASE,
    })
      .addOperation(contract.call(func, ...params))
      .setTimeout(60)
      .build();
    const prepared = await server.prepareTransaction(tx);
    prepared.sign(keypair);
    const sent = await server.sendTransaction(prepared);
    if (sent.status === "ERROR") {
      throw new Error(`${func} rejected: ${JSON.stringify(sent.errorResult ?? sent)}`);
    }
    for (let i = 0; i < 60; i += 1) {
      const result = await server.getTransaction(sent.hash);
      if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) return sent.hash;
      if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new Error(`${func} failed (${sent.hash})`);
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    throw new Error(`${func} not confirmed in time (${sent.hash})`);
  };

  const secretFor = (index) => sha256(`${houseSecret}:${index}`);
  const commitFor = (index) => sha256(secretFor(index));
  const secrets = secretsFor(houseSecret);

  // Fast path used by the game page: settle just the requested game with no
  // full-history scan and no commitment rotation (the cron does both).
  if (gameId) {
    let game;
    try {
      game = await simulate("get_game", [u64(gameId)]);
    } catch {
      return { revealed: 0, hashes: [], committed: "unchanged" };
    }
    const status = game
      ? Array.isArray(game.status)
        ? game.status[0]
        : STATUSES[Number(game.status)]
      : null;
    if (!game || status !== STATUSES[WAITING_FOR_HOUSE]) {
      return { revealed: 0, hashes: [], committed: "unchanged" };
    }
    const entry = secrets.get(toHex(game.house_commit));
    if (!entry) return { revealed: 0, hashes: [], committed: "unknown" };
    try {
      const hash = await submit("reveal_house", [house, u64(gameId), bytes32(entry.secret)]);
      return { revealed: 1, hashes: [hash], committed: "unchanged", gameId };
    } catch (error) {
      log.warn?.(`reveal_house ${gameId} skipped: ${error.message}`);
      return { revealed: 0, hashes: [], committed: "unchanged", gameId };
    }
  }

  const current = toHex(await simulate("get_house_commit"));
  if (!current) {
    const hash = await submit("house_commit", [house, bytes32(commitFor(0))]);
    return { revealed: 0, hashes: [hash], committed: "index 0" };
  }

  const count = Number(await simulate("get_game_count"));
  // Scan newest-first so a single trigger settles the round a player just finished.
  const hashes = [];
  let revealed = 0;
  for (let id = count; id >= 1; id -= 1) {
    let game;
    try {
      game = await simulate("get_game", [u64(id)]);
    } catch {
      continue;
    }
    if (!game) continue;
    const status = Array.isArray(game.status) ? game.status[0] : STATUSES[Number(game.status)];
    if (status !== STATUSES[WAITING_FOR_HOUSE]) continue;
    const entry = secrets.get(toHex(game.house_commit));
    if (!entry) continue;
    try {
      const hash = await submit("reveal_house", [house, u64(id), bytes32(entry.secret)]);
      hashes.push(hash);
      revealed += 1;
    } catch (error) {
      log.warn?.(`reveal_house ${id} skipped: ${error.message}`);
    }
  }

  const currentEntry = secrets.get(current);
  if (!currentEntry) return { revealed, hashes, committed: "unknown" };
  // Rotate so a revealed secret is never accepted for new bets. Skipping
  // rotation on quiet runs keeps the index budget for actual reveals.
  if (!shouldRotateCommitment({ revealed, currentIndex: currentEntry.index })) {
    return { revealed, hashes, committed: `index ${currentEntry.index}` };
  }
  const commitHash = await submit("house_commit", [
    house,
    bytes32(commitFor(currentEntry.index + 1)),
  ]);
  hashes.push(commitHash);
  return {
    revealed,
    hashes,
    committed: `index ${currentEntry.index + 1}`,
  };
}

module.exports = { settleHouse, shouldRotateCommitment, MAX_INDEX, LEGACY_EXHAUSTED_INDEX };
