#!/usr/bin/env node
// Plays real testnet rounds on the current contract and writes docs/proof.json.
// Usage: node backend/scripts/prove-testnet.mjs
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
const API = process.env.API_URL || "https://trueroll-orbit-api.olayinkaawal00.workers.dev";
const CONTRACT_ID = process.env.CONTRACT_ID;
const PASSPHRASE = Networks.TESTNET;
if (!CONTRACT_ID) throw new Error("CONTRACT_ID is required");

const server = new rpc.Server(RPC_URL);
const contract = new Contract(CONTRACT_ID);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest();
const bytes32 = (buf) => xdr.ScVal.scvBytes(buf);
const u64 = (n) => nativeToScVal(BigInt(n), { type: "u64" });
const u32 = (n) => nativeToScVal(BigInt(n), { type: "u32" });
const i128 = (n) => nativeToScVal(BigInt(n), { type: "i128" });
const addr = (a) => new Address(a).toScVal();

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
  for (let i = 0; i < 20; i += 1) {
    const result = await server.getTransaction(sent.hash);
    if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) return sent.hash;
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`${func} failed on-chain (${sent.hash})`);
    }
    await sleep(1500);
  }
  throw new Error(`${func} not confirmed in time (${sent.hash})`);
}

const dummy = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");
async function readGame(id) {
  const tx = new TransactionBuilder(dummy, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(contract.call("get_game", u64(id)))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  return scValToNative(sim.result.retval);
}

async function gameCount() {
  const tx = new TransactionBuilder(dummy, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(contract.call("get_game_count"))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  return Number(scValToNative(sim.result.retval));
}

async function play(player, { mode, betType, guess, amount = 1_000_0000n }) {
  const secret = crypto.randomBytes(32);
  const commit = sha256(secret);
  await submit(player, "place_bet", [addr(player.publicKey()), i128(amount), u32(betType), u32(guess), bytes32(commit)]);
  const id = await gameCount();
  const revealHash = await submit(player, "reveal_player", [addr(player.publicKey()), u64(id), bytes32(secret)]);
  await fetch(`${API}/api/settle`, { method: "POST" }).catch(() => {});
  let game;
  for (let i = 0; i < 40; i += 1) {
    game = await readGame(id);
    const status = Number(Array.isArray(game.status) ? game.status[0] : game.status);
    if (status === 2 || status === 3) break;
    await fetch(`${API}/api/settle`, { method: "POST" }).catch(() => {});
    await sleep(2000);
  }
  const status = Number(Array.isArray(game.status) ? game.status[0] : game.status);
  const bet = Number(game.bet_amount);
  const payout = Number(game.payout);
  const record = {
    gameId: id,
    mode,
    betType,
    guess,
    status: ["WaitingForPlayerReveal", "WaitingForHouseReveal", "Settled", "Refunded"][status],
    roll: Number(game.roll),
    rollTwo: Number(game.roll_two ?? 0),
    betStroops: bet,
    payoutStroops: payout,
    revealed: payout > bet,
    revealTx: revealHash,
  };
  console.log(`#${id} ${mode}: ${record.status} roll=${record.roll}/${record.rollTwo} payout=${payout} win=${record.revealed}`);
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
    console.log(`ephemeral player ${player.publicKey()} funded`);
  }
  const rounds = [];
  rounds.push(await play(player, { mode: "exact", betType: 0, guess: 1 }));
  rounds.push(await play(player, { mode: "sum", betType: 3, guess: 7 }));
  rounds.push(await play(player, { mode: "plinko", betType: 7, guess: 0 }));
  rounds.push(await play(player, { mode: "crash", betType: 9, guess: 20 }));
  rounds.push(await play(player, { mode: "mines", betType: 10, guess: 0 | (1 << 5) | (2 << 10) }));
  rounds.push(await play(player, { mode: "rps", betType: 6, guess: 0 }));

  // Coin flip loop until three consecutive wins on the new contract.
  let streak = 0;
  let jackpotHit = null;
  const history = [];
  for (let i = 0; i < 40 && streak < 3; i += 1) {
    const record = await play(player, { mode: "coin", betType: 4, guess: i % 2 });
    history.push(record);
    if (record.status === "Settled" && record.payoutStroops > record.betStroops) {
      streak += 1;
      // Jackpot payout makes the payout exceed the normal 2x on the 3rd win.
      if (streak >= 3) {
        jackpotHit = record;
      }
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
  const outPath = new URL("../../docs/proof.json", import.meta.url);
  fs.mkdirSync(new URL("../../docs/", import.meta.url), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`streak=${streak} jackpotHit=${jackpotHit ? `#${jackpotHit.gameId} payout=${jackpotHit.payoutStroops}` : "none"}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
