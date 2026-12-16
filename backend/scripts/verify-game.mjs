#!/usr/bin/env node
// Independently verifies a settled TrueRoll game from on-chain data.
// Usage: node backend/scripts/verify-game.mjs <gameId> <playerSecretHex> <houseSecretHex>
import "dotenv/config";
import crypto from "node:crypto";
import { Contract, Networks, TransactionBuilder, nativeToScVal, scValToNative } from "@stellar/stellar-sdk";
import { Server } from "@stellar/stellar-sdk/rpc";

const [gameIdRaw, playerSecret, houseSecret] = process.argv.slice(2);
const contractId = process.env.CONTRACT_ID;
const rpcUrl = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const passphrase = Networks.TESTNET;

const hexBytes = (hex) => {
  const clean = String(hex || "").trim().replace(/^0x/i, "");
  if (!/^[0-9a-f]{64}$/i.test(clean)) throw new Error("secret must be 32 bytes of hex");
  return Buffer.from(clean, "hex");
};
const sha = (hex) => crypto.createHash("sha256").update(hexBytes(hex)).digest("hex");
const u32 = (buf, off) => buf.readUInt32BE(off);

const die = (xor, off) => (u32(xor, off) % 6) + 1;

async function main() {
  if (!contractId) throw new Error("CONTRACT_ID is required");
  if (!gameIdRaw || !playerSecret || !houseSecret) {
    throw new Error("usage: verify-game.mjs <gameId> <playerSecretHex> <houseSecretHex>");
  }
  const sourceAccount = (process.env.VERIFY_SOURCE || "").trim();
  if (!sourceAccount) throw new Error("VERIFY_SOURCE is required (any funded testnet G-address for simulation)");
  const server = new Server(rpcUrl);
  const contract = new Contract(contractId);
  const source = await server.getAccount(sourceAccount);
  const tx = new TransactionBuilder(source, {
    fee: "100",
    networkPassphrase: passphrase,
  })
    .addOperation(contract.call("get_game", nativeToScVal(BigInt(gameIdRaw), { type: "u64" })))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  const game = scValToNative(sim.result.retval);
  const playerCommit = Buffer.from(game.player_commit).toString("hex");
  const houseCommit = Buffer.from(game.house_commit).toString("hex");
  const a = hexBytes(playerSecret);
  const b = hexBytes(houseSecret);
  const xor = Buffer.from(a.map((byte, i) => byte ^ b[i]));
  const die1 = die(xor, 0);
  const die2 = die(xor, 4);
  const issues = [];
  if (sha(playerSecret) !== playerCommit) issues.push("player secret does not match player_commit");
  if (sha(houseSecret) !== houseCommit) issues.push("house secret does not match house_commit");
  if (Number(game.roll) !== die1) issues.push(`derived die1=${die1} but chain roll=${game.roll}`);
  if ([0, 3].includes(Number(game.bet_type)) && Number(game.roll_two) !== die2) {
    issues.push(`derived die2=${die2} but chain roll_two=${game.roll_two}`);
  }
  if (issues.length) {
    console.error(`Game #${gameIdRaw} FAILED verification:`);
    issues.forEach((issue) => console.error(`  - ${issue}`));
    process.exit(1);
  }
  console.log(
    `Game #${gameIdRaw} verified: dice ${die1}${[0, 3].includes(Number(game.bet_type)) ? ` & ${die2}` : ""}, bet_type ${game.bet_type}, payout ${game.payout}`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
