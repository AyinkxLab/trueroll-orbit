import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import {
  Address,
  Contract,
  Keypair,
  Networks,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";
import { x402Client, x402HTTPClient } from "@x402/fetch";
import { createEd25519Signer, getNetworkPassphrase } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { findGameId, parseAgentConfig } from "./lib.mjs";

dotenv.config({ path: fileURLToPath(new URL("./.env", import.meta.url)), quiet: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function payForTicket({ url, httpClient, client, network, rpcUrl }) {
  const first = await fetch(url);
  if (first.status !== 402) {
    throw new Error(`Expected an x402 402 challenge, got ${first.status}: ${await first.text()}`);
  }
  const paymentRequired = httpClient.getPaymentRequiredResponse((name) => first.headers.get(name));
  const paymentPayload = await client.createPaymentPayload(paymentRequired);
  const networkPassphrase = getNetworkPassphrase(network);
  const tx = new Transaction(paymentPayload.payload.transaction, networkPassphrase);
  const envelope = tx.toEnvelope();
  const txExt = envelope.value.tx.ext;
  const sorobanData = txExt.type === "sorobanData" ? txExt.value : undefined;
  // The testnet facilitator rejects higher fees; quickstart sets the inner fee to 1 stroop.
  const paidPayload = sorobanData
    ? {
        ...paymentPayload,
        payload: {
          ...paymentPayload.payload,
          transaction: TransactionBuilder.cloneFrom(tx, {
            fee: "1",
            sorobanData,
            networkPassphrase,
          })
            .build()
            .toXDR(),
        },
      }
    : paymentPayload;
  const headers = httpClient.encodePaymentSignatureHeader(paidPayload);
  const paid = await fetch(url, { headers });
  const settle = (() => {
    try {
      return httpClient.getPaymentSettleResponse((name) => paid.headers.get(name));
    } catch {
      return null;
    }
  })();
  if (paid.status !== 200) {
    throw new Error(`Paid ticket request failed (${paid.status}): ${await paid.text()} (rpc ${rpcUrl})`);
  }
  return { ticket: await paid.json(), settle };
}

async function submit(server, tx) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") {
    throw new Error(`Transaction rejected: ${JSON.stringify(sent.errorResult ?? sent)}`);
  }
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const result = await server.getTransaction(sent.hash);
    if (result.status === "SUCCESS") return { hash: sent.hash, result };
    if (result.status === "FAILED") throw new Error(`Transaction ${sent.hash} failed on-chain`);
    await sleep(1500);
  }
  throw new Error(`Timed out waiting for transaction ${sent.hash}`);
}

async function invoke(server, passphrase, contractId, player, keypair, method, args) {
  const account = await server.getAccount(player);
  const tx = new TransactionBuilder(account, { fee: "100000", networkPassphrase: passphrase })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(60)
    .build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(keypair);
  return submit(server, prepared);
}

async function playRound({ config, keypair, server, httpClient, client, mode }) {
  const { apiUrl, network, rpcUrl } = config;
  const player = keypair.publicKey();
  const query = new URLSearchParams({
    player,
    mode,
    guess: String(config.guessFor(mode)),
    wager: String(config.wagerStroops),
  });
  const { ticket, settle } = await payForTicket({
    url: `${apiUrl}/api/agent/round?${query}`,
    httpClient,
    client,
    network,
    rpcUrl,
  });
  if (ticket.player !== player) throw new Error("Ticket player does not match this agent key");

  const placeTx = new Transaction(ticket.placeBetXdr, getNetworkPassphrase(network));
  placeTx.sign(keypair);
  const placed = await submit(server, placeTx);

  let gameId = null;
  for (let attempt = 0; attempt < 20 && !gameId; attempt += 1) {
    const history = await (await fetch(`${apiUrl}/api/history?limit=10`)).json();
    gameId = findGameId(history.games, player, ticket.commit);
    if (!gameId) await sleep(1500);
  }
  if (!gameId) throw new Error("Placed bet was not found in recent games");

  const revealed = await invoke(
    server,
    getNetworkPassphrase(network),
    ticket.contractId,
    player,
    keypair,
    "reveal_player",
    [
      Address.fromString(player).toScVal(),
      nativeToScVal(BigInt(gameId), { type: "u64" }),
      nativeToScVal(Buffer.from(ticket.secret, "hex"), { type: "bytes" }),
    ],
  );

  let game = null;
  const deadline = Date.now() + config.settleTimeoutMs;
  while (Date.now() < deadline) {
    game = await (await fetch(`${apiUrl}/api/game/${gameId}`)).json();
    if (game.status === "Settled" || game.status === "Refunded") break;
    await sleep(3000);
  }

  return {
    mode,
    roundId: ticket.roundId,
    gameId,
    x402Settlement: settle,
    placeBetTx: placed.hash,
    revealPlayerTx: revealed.hash,
    status: game?.status ?? "WaitingForHouseReveal",
    roll: game?.roll ?? null,
    payoutStroops: game?.payout ?? null,
  };
}

async function main() {
  const config = parseAgentConfig(process.env);
  const keypair = Keypair.fromSecret(config.secret);
  const server = new rpc.Server(config.rpcUrl, { allowHttp: config.rpcUrl.startsWith("http://") });
  const signer = createEd25519Signer(config.secret, config.network);
  const client = new x402Client().register(
    "stellar:*",
    new ExactStellarScheme(signer, { url: config.rpcUrl }),
  );
  const httpClient = new x402HTTPClient(client);

  console.log(`Agent ${signer.address} playing ${config.rounds} round(s) on ${config.apiUrl}`);
  for (let i = 1; i <= config.rounds; i += 1) {
    const mode = config.modes[(i - 1) % config.modes.length];
    const result = await playRound({ config, keypair, server, httpClient, client, mode });
    console.log(`Round ${i}/${config.rounds}:`, JSON.stringify(result));
  }
}

main().catch((error) => {
  console.error("Agent failed:", error.message);
  process.exit(1);
});
