// Gives a throwaway agent account testnet USDC and, if needed, its USDC
// trustline. The house account pays the transfer.
//
//   AGENT_SECRET=S... HOUSE_SECRET=S... node scripts/fund-agent.cjs [usdc amount]
const {
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} = require("@stellar/stellar-sdk");

const horizon = new Horizon.Server(
  process.env.HORIZON_URL || "https://horizon-testnet.stellar.org",
);
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const usdc = new Asset("USDC", USDC_ISSUER);
const amount = process.argv[2] || "1";

const agent = Keypair.fromSecret(process.env.AGENT_SECRET || "");
const house = Keypair.fromSecret(process.env.HOUSE_SECRET || "");

async function submit(keypair, operation) {
  const account = await horizon.loadAccount(keypair.publicKey());
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();
  tx.sign(keypair);
  const result = await horizon.submitTransaction(tx);
  return result.hash;
}

(async () => {
  const account = await horizon.loadAccount(agent.publicKey());
  const hasTrustline = account.balances.some(
    (balance) => balance.asset_code === "USDC" && balance.asset_issuer === USDC_ISSUER,
  );
  if (!hasTrustline) {
    console.log("trustline tx", await submit(agent, Operation.changeTrust({ asset: usdc })));
  }
  console.log(
    "usdc transfer tx",
    await submit(
      house,
      Operation.payment({
        destination: agent.publicKey(),
        asset: usdc,
        amount: String(amount),
      }),
    ),
  );
})().catch((error) => {
  console.error("ERR", error.message || JSON.stringify(error.response?.data || error));
  process.exit(1);
});
