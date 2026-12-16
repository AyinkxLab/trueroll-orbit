const { Address, Asset, BASE_FEE, Contract, Horizon, Keypair, Networks, Operation, TransactionBuilder, rpc } = require("@stellar/stellar-sdk");
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const CONTRACT_ID = process.argv[2];
const house = Keypair.fromSecret(process.argv[3]);
const issuer = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const usdc = new Asset("USDC", issuer);
const usdcSac = usdc.contractId(Networks.TESTNET);
const contract = new Contract(CONTRACT_ID);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function submit(kp, op) {
  const acct = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(60).build();
  const p = await server.prepareTransaction(tx); p.sign(kp);
  const s = await server.sendTransaction(p);
  if (s.status === "ERROR") throw new Error(JSON.stringify(s.errorResult || s));
  for (let i=0;i<25;i++){ const r=await server.getTransaction(s.hash); if (r.status==="SUCCESS") return s.hash; if (r.status==="FAILED") throw new Error("failed "+s.hash); await sleep(1500);} throw new Error("timeout");
}
(async () => {
  const acc = await horizon.loadAccount(house.publicKey());
  const hasTrust = (acc.balances || []).some((b) => b.asset_code === "USDC" && b.asset_issuer === issuer);
  if (!hasTrust) {
    const tx = new TransactionBuilder(acc, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(Operation.changeTrust({ asset: usdc })).setTimeout(60).build();
    tx.sign(house); const r = await horizon.submitTransaction(tx); console.log("trust tx", r.hash);
  }
  console.log("set_usdc", await submit(house, contract.call("set_usdc_token", new Address(house.publicKey()).toScVal(), new Address(usdcSac).toScVal())));
})().catch(e => { console.error("ERR", e.message || JSON.stringify(e.response?.data || e)); process.exit(1); });
