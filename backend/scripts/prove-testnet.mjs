#!/usr/bin/env node
// Plays real testnet rounds on the current contract and writes docs/proof.json.
// Requires HOUSE_SECRET (same value as the Worker secret) so the house reveal is
// submitted directly instead of waiting for the Worker cron.
import crypto from "node:crypto";
import fs from "node:fs";
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
  rpc,
} from "@stellar/stellar-sdk";

const RPC_URL = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const CONTRACT_ID = process.env.CONTRACT_ID;
const HOUSE_SECRET = process.env.HOUSE_SECRET;
const PASSPHRASE = Networks.TESTNET;
if (!CONTRACT_ID || !HOUSE_SECRET) throw new Error("CONTRACT_ID and HOUSE_SECRET are required");

const server = new rpc.Server(RPC_URL);
const contract = new Contract(CONTRACT_ID);
const house = Keypair.fromSecret(HOUSE_SECRET);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest();
const bytes32 = (buf) => xdr.ScVal.scvBytes(buf);
const u64 = (n) => nativeToScVal(BigInt(n), { type: "u64" });
const u32 = (n) => nativeToScVal(BigInt(n), { type: "u32" });
const i128 = (n) => nativeToScVal(BigInt(n), { type: "i128" });
const addr = (a) => new Address(a).toScVal();
const dummy = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");

const houseSecrets = new Map();
for (let i = 0; i <= 5000; i += 1) {
  const secret = sha256(Buffer.from(`${HOUSE_SECRET}:${i}`));
  houseSecrets.set(sha256(secret).toString("hex"), secret);
}

async function submit(keypair, func, params) {
  const account = await server.getAccount(keypair.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(contract.call(func, ...params))
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(keypair);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`${func} rejected: ${JSON.stringify(sent.errorResult ?? sent)}`);
  for (let i = 0; i < 25; i += 1) {
    const result = await server.getTransaction(sent.hash);
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) return sent.hash;
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`${func} failed on-chain (${sent.hash})`);
    }
    await sleep(1500);
  }
  throw new Error(`${func} not confirmed in time (${sent.hash})`);
}

async function simulate(func, params = []) {
  const tx = new TransactionBuilder(dummy, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(contract.call(func, ...params))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  return scValToNative(sim.result.retval);
}

const STATUSES = ["WaitingForPlayerReveal", "WaitingForHouseReveal", "Settled", "Refunded"];
const statusName = (value) => {
  if (typeof value === "string") return value;
  const numeric = Number(Array.isArray(value) ? value[0] : value);
  return STATUSES[numeric] ?? String(value);
};

const readGame = (id) => simulate("get_game", [u64(id)]);

async function play(player, { mode, betType, guess, amount = 10_000_000n }) {
  const secret = crypto.randomBytes(32);
  const commit = sha256(secret);
  const placeTx = await submit(player, "place_bet", [
    addr(player.publicKey()),
    i128(amount),
    u32(betType),
    u32(guess),
    bytes32(commit),
  ]);
  const id = Number(await simulate("get_game_count"));
  const revealTx = await submit(player, "reveal_player", [
    addr(player.publicKey()),
    u64(id),
    bytes32(secret),
  ]);

  let game = await readGame(id);
  const houseSecret = houseSecrets.get(Buffer.from(game.house_commit).toString("hex"));
  if (!houseSecret) throw new Error(`no house secret for game #${id} commitment`);
  let houseTx = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      houseTx = await submit(house, "reveal_house", [addr(house.publicKey()), u64(id), bytes32(houseSecret)]);
      break;
    } catch (error) {
      game = await readGame(id);
      if (statusName(game.status) === "Settled" || statusName(game.status) === "Refunded") break;
      if (attempt === 3) throw error;
    }
  }
  game = await readGame(id);
  const bet = Number(game.bet_amount);
  const payout = Number(game.payout);
  const record = {
    gameId: id,
    mode,
    betType,
    guess,
    status: statusName(game.status),
    roll: Number(game.roll),
    rollTwo: Number(game.roll_two ?? 0),
    betStroops: bet,
    payoutStroops: payout,
    won: payout > bet,
    placeTx,
    revealTx,
    houseTx,
  };
  console.log(
    `#${id} ${mode}: ${record.status} roll=${record.roll}/${record.rollTwo} payout=${payout} won=${record.won} houseTx=${houseTx}`,
  );
  return record;
}

async function main() {
  let player;
  if (process.env.PLAYER_SECRET) {
    player = Keypair.fromSecret(process.env.PLAYER_SECRET);
  } else {
    player = Keypair.random();
    const res = await fetch(`https://friendbot.stellar.org?addr=${player.publicKey()}`);
    if (!res.ok) throw new Error("friendbot failed");
    await sleep(3000);
    console.log(`ephemeral player ${player.publicKey()} funded`);
  }
  const rounds = [];
  if (process.env.COIN_ONLY !== "1") {
    rounds.push(await play(player, { mode: "exact", betType: 0, guess: 1 }));
    rounds.push(await play(player, { mode: "plinko", betType: 7, guess: 0 }));
    rounds.push(await play(player, { mode: "crash", betType: 9, guess: 20 }));
    rounds.push(await play(player, { mode: "mines", betType: 10, guess: 0 | (1 << 5) | (2 << 10) }));
  }

  let streak = 0;
  let jackpotHit = null;
  const history = [];
  const maxCoin = Number(process.env.MAX_ROUNDS || 24);
  for (let i = 0; i < maxCoin && streak < 3; i += 1) {
    const record = await play(player, { mode: "coin", betType: 4, guess: i % 2 });
    history.push(record);
    if (record.status === "Settled" && record.payoutStroops > record.betStroops) {
      streak += 1;
      // A jackpot hit makes the payout exceed the normal 2x for a coin win.
      if (streak >= 3 && record.payoutStroops > record.betStroops * 2) jackpotHit = record;
    } else if (record.status === "Settled" && record.payoutStroops < record.betStroops) {
      streak = 0;
    }
  }
  const out = {
    generatedAt: new Date().toISOString(),
    contractId: CONTRACT_ID,
    player: player.publicKey(),
    rounds,
    coinStreakGames: history,
    jackpotHit,
    streakAfter: streak,
  };
  const outPath = new URL(
    process.env.PROOF_OUT ? `../../docs/${process.env.PROOF_OUT}` : "../../docs/proof.json",
    import.meta.url,
  );
  fs.mkdirSync(new URL("../../docs/", import.meta.url), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(
    `streak=${streak} jackpotHit=${jackpotHit ? `#${jackpotHit.gameId} payout=${jackpotHit.payoutStroops}` : "none"}`,
  );
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
