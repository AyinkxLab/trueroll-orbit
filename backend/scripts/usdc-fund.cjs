const { Address, Asset, BASE_FEE, Contract, Horizon, Keypair, Networks, TransactionBuilder, nativeToScVal, rpc } = require("@stellar/stellar-sdk");
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const CONTRACT_ID = process.argv[2];
const house = Keypair.fromSecret(process.argv[3]);
const usdc = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
const sac = new Contract(usdc.contractId(Networks.TESTNET));
(async()=>{
  await new Promise(r=>setTimeout(r,4000));
  const acc = await horizon.loadAccount(house.publicKey());
  const b = acc.balances.find(x=>x.asset_code==="USDC");
  console.log("house USDC", b.balance);
  const amount = Math.floor(Number(b.balance) * 0.8 * 1e7);
  const tx = new TransactionBuilder(acc,{fee:BASE_FEE,networkPassphrase:Networks.TESTNET}).addOperation(sac.call("transfer", new Address(house.publicKey()).toScVal(), new Address(CONTRACT_ID).toScVal(), nativeToScVal(BigInt(amount), {type:"i128"}))).setTimeout(60).build();
  const p = await server.prepareTransaction(tx); p.sign(house);
  const s = await server.sendTransaction(p);
  for(let i=0;i<20;i++){ const r=await server.getTransaction(s.hash); if(r.status==="SUCCESS"){ console.log("funded contract USDC tx", s.hash, "amount", amount); return;} if(r.status==="FAILED") throw new Error("failed"); await new Promise(r=>setTimeout(r,1500)); }
  throw new Error("timeout");
})().catch(e=>{console.error("ERR", e.message || e); process.exit(1);});
