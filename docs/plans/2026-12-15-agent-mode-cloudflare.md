# Agent Mode on Cloudflare Workers Implementation Plan

> Execute with godmode:inline-execution task by task. Steps use checkboxes for tracking.

**Goal:** Ship the approved non-custodial x402 "Agent Mode" round ticket, with the Express backend running on Cloudflare Workers and a scripted demo agent completing a round on Stellar testnet.
**Design:** docs/plans/2026-12-15-agent-mode-design.md (approved 2026-12-15; hosting decision: Cloudflare, user's call)
**Architecture:** Existing Express app (`backend/src/app.js`) is served on Workers through `node:http` `createServer` + `cloudflare:node` `handleAsNodeRequest`. Tickets live in a KV namespace when the `AGENT_KV` binding exists, otherwise in a capped in-memory Map for local tests. The frontend gets an Agent Panel pointing at the Worker URL. `agent/` holds the runnable x402 client.
**Stack:** Node 20 (CI) / 24 (local), Express 4.22, `@stellar/stellar-sdk` 17, `@x402/express` + `@x402/core` + `@x402/stellar` 2.34.0, `@x402/fetch` 2.34.0 (agent only), wrangler 4.173.1, React 18 + Vite 5, Jest 29, Vitest.

## Global Constraints
- Testnet only; no mainnet, no real funds, no server-held player keys, no secrets in logs/feed/frontend.
- Contract unchanged. x402 v2 exact scheme, `stellar:testnet`, testnet USDC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (7 decimals), price `$0.01`, facilitator `https://www.x402.org/facilitator`.
- `@x402/express@2.34.0` peer-requires `express ^4.22.3 || ^5.3.0`; bump express to `^4.22.3`.
- Cloudflare account `b3c7a54dba9f12f44b0cc4454b60dc84` (Olayinkaawal00@gmail.com's Account), Worker name `trueroll-orbit-api`, KV binding `AGENT_KV`.
- Every commit is in-window (on/after 2026-12-15) under Ayinkx; never rewrite the three earlier commits or the old repo.
- GitHub Pages origin allowed by CORS: `https://ayinkxlab.github.io`; live pages base `/trueroll-orbit/`.
- No secret (player secret, house secret, agent secret, API token) is ever committed or printed in CI logs.

## Review Focus
1. A paid request whose `player` query param differs from the signing account of the payment must be rejected (400), not issued a ticket for someone else's key.
2. An unpaid or malformed `PAYMENT-SIGNATURE` request must still get a valid x402 v2 `402` challenge with `PAYMENT-REQUIRED` header.
3. A ticket recovered from KV must be byte-identical to the issued one (same `secret`, `commit`, `placeBetXdr`) and expire after 24h TTL.
4. RPC failures while building `placeBetXdr` must return `502` without echoing the generated secret.
5. The Worker must not fall back to a per-isolate Map when `AGENT_KV` is bound; ticket recovery must work across isolates.

## Sources
- x402 Stellar quickstart: https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide (checked 2026-12-15); server middleware `paymentMiddlewareFromConfig(routes, new HTTPFacilitatorClient({url}), [{network, server: new ExactStellarScheme()}])`; client `x402Client` + `x402HTTPClient`, `createEd25519Signer`, fee override to `"1"`.
- `@x402/express@2.34.0` CJS dist: https://unpkg.com/@x402/express@2.34.0/dist/cjs/index.js (checked 2026-12-15); `paymentMiddlewareFromConfig` exported; route config keyed by `"GET <path>"`, `req.path` relative to mount.
- Signing Soroban invocations: https://developers.stellar.org/docs/build/guides/transactions/signing-soroban-invocations (checked 2026-12-15); source-account authorization needs only the envelope signature (`prepareTransaction` + `tx.sign(keypair)`).
- Cloudflare `node:http` server + `cloudflare:node`: https://developers.cloudflare.com/workers/runtime-apis/nodejs/http/ (checked 2026-12-15); `compatibility_date` >= 2025-09-01 enables server modules automatically.
- House bot/deploy scripts read from repo: `scripts/deploy-testnet.mjs` (prints contract id + house secret), `backend/scripts/house.mjs`.

## File Map
| File | Action | Responsibility |
| --- | --- | --- |
| `backend/package.json` | Modify | deps: express ^4.22.3, `@x402/core`, `@x402/express`, `@x402/stellar` 2.34.0; scripts `worker:dev`, `deploy` |
| `backend/src/agentTickets.js` | Create | ticket store (memory + KV), secret/commit, payer extraction, `buildPlaceBetXdr` |
| `backend/src/agentRoutes.js` | Create | `/api/agent/*` router + x402 middleware wiring |
| `backend/src/app.js` | Modify | accept `{ contract, tickets, agent }`, mount agent router |
| `backend/worker.mjs` | Create | Workers entry: `createServer(app)` + `handleAsNodeRequest` |
| `backend/wrangler.jsonc` | Create | Worker config, vars, KV binding, compat date |
| `backend/src/__tests__/agent.test.js` | Create | route + ticket tests |
| `backend/src/__tests__/agentTickets.test.js` | Create | store cap/TTL/KV tests, payer parsing |
| `backend/.env.example` | Modify | document Agent Mode vars |
| `agent/package.json` | Create | deps `@x402/fetch`, `@x402/stellar`, `@stellar/stellar-sdk`, `dotenv`; `start`, `test` |
| `agent/agent.mjs` | Create | runnable demo agent |
| `agent/lib.mjs` | Create | config validation + result parsing helpers |
| `agent/lib.test.mjs` | Create | node:test unit checks |
| `agent/README.md`, `agent/.env.example` | Create | prerequisites, commands |
| `frontend/src/lib/api.js` | Create | `API_URL` from `VITE_API_URL` (default `http://localhost:3001`) |
| `frontend/src/components/AgentPanel.jsx` | Create | info + quick-start + recent rounds (5s poll) |
| `frontend/src/components/AgentPanel.test.jsx` | Create | rendering, polling, no-secret assertions |
| `frontend/src/App.jsx`, `frontend/.env.example` | Modify | mount panel; document `VITE_API_URL` |
| `.github/workflows/pages.yml` | Modify | pass `VITE_API_URL: ${{ vars.API_URL }}` |
| `README.md` | Modify | Full Orbit changes, agent mode, Cloudflare deploy, tx hashes |

## Task 1: Backend agent core (tickets + routes + x402)

**Files:** `backend/src/agentTickets.js`, `backend/src/agentRoutes.js`, `backend/src/app.js`, `backend/package.json`, tests above.
**Covers:** acceptance criteria 1, 2, 4 (route/store half), error taxonomy.
**Interfaces:**
- `createMemoryTicketStore({ ttlMs = 86_400_000, max = 1000, now = Date.now } = {})` → `{ put(ticket), get(id), addSummary(summary), listSummaries(), size() }` (sync; `get` returns `null` when missing/expired; `put` evicts oldest and prunes expired at cap; summaries capped at 50 newest-first).
- `createKvTicketStore(kv, { ttlSec = 86_400, feedMax = 50, now = Date.now } = {})` → same method names, all `async`; keys `agent:ticket:<roundId>` (`expirationTtl: ttlSec`) and `agent:feed` (JSON array of summaries capped at `feedMax`). `shortcut: KV feed is read-modify-write, acceptable at demo traffic`.
- `sha256Hex32(secretHex)` (commit = sha256 of the 32 secret bytes).
- `payerFromPaymentHeader(headerValue, networkPassphrase)` → Stellar G-address source of the signed transaction in the base64 JSON `payload.transaction`, or `null` when missing/malformed.
- `buildPlaceBetXdr({ contractService, player, guess, wagerStroops, commitHex })` → unsigned prepared transaction XDR string; uses `contractService.server`, `.passphrase`, `.contractId`, `server.getAccount(player)`, `Contract.call("place_bet", address, i128, u32, bytes32)`, `server.prepareTransaction(tx)`; throws on simulation failure.
- `createAgentRouter({ contractService, ticketStore, config, paymentMiddleware })` → Express Router mounted at `/api/agent`. `config = { payTo, price = "$0.01", network = "stellar:testnet", facilitatorUrl = "https://www.x402.org/facilitator", tokenContractId, wagerMinStroops = 1_000_000, wagerMaxStroops = service.maxBet?, ttlMs }`.
  - `GET /round` behind x402 when `config.payTo` is set; when unset returns `503 {error: "Agent Mode is not configured on this server"}`.
  - Route config for middleware: `{ "GET /round": { accepts: { scheme: "exact", price, network, payTo } } }` built with `paymentMiddlewareFromConfig` + `HTTPFacilitatorClient` + `ExactStellarScheme`. Tests may inject a fake `paymentMiddleware`.
  - Handler: parse `player` (valid G-address via `StrKey.isValidEd25519PublicKey`), `guess` int 1–6, `wager` integer stroops in [min, maxBet]; extract payer from `PAYMENT-SIGNATURE`; payer must equal `player`. Generate `crypto.randomBytes(32)`, commit, build XDR, store ticket `{roundId (randomUUID), player, guess, wager, secret, commit, placeBetXdr, contractId, createdAt, expiresAt}`, add summary without secret, return ticket with `revealArgs: { player, playerSecret: secret }`. Log only roundId + player.
  - `GET /round/:id` → stored ticket (200) or `404 {error: "Round ticket not found or expired"}`.
  - `GET /info` → `{ enabled, price, network, tokenContractId, contractId, facilitatorUrl, wagerMinStroops, wagerMaxStroops, rounds: [summaries] }`.
  - `GET /rounds` → `{ rounds: summaries }` (latest 50, no secrets).
- `createApp({ contract, rateLimit, log, tickets, agent })`: if `agent` provided (or `process.env.AGENT_X402_PAY_TO` set at call time) build store = `tickets || createMemoryTicketStore()` and mount router.

**Tests (Jest + Supertest):**
- `agentTickets.test.js`: memory store put/get, expired get → null, cap evicts oldest, summaries newest-first capped 50 and contain no `secret`; KV store uses a fake in-memory `{get,put}` with options `{expirationTtl}` verified, TTL option 86400; payer parsing: valid signed tx XDR (built in test with a random keypair) → G-address, garbage/base64-invalid → null; `sha256Hex32` known vector.
- `agent.test.js`: fake contract service `{ contractId, passphrase, server: { getAccount: jest.fn() }, getMaxBet? }` and stub `buildPlaceBetXdr` injection OR fake server returning prepared tx (prefer injecting `buildPlaceBetXdr` through router factory option to avoid RPC); unconfigured `/api/agent/round` → 503 even with query; configured with fake payment middleware that sets payer header and calls next → 200 ticket with 64-hex secret, commit = sha256(hex→bytes), roundId uuid, `revealArgs.playerSecret === secret`, `placeBetXdr` present; invalid guess 0/7/abc → 400; wager below min → 400; invalid player → 400; payer mismatch → 400; `/round/:id` returns same ticket without secret leak differences and 404 for unknown; `/info` and `/rounds`; feed never includes `secret`/`placeBetXdr`; buildPlaceBetXdr throws → 502 with generic message and body text does not contain the generated secret (capture log spy too); real x402 middleware test with fake facilitator: freeze a real 402 by stubbing `global.fetch` for facilitator `/supported` returning `{kinds:[{x402Version:2,scheme:"exact",network:"stellar:testnet"}]}` (verify shape against installed package), then `GET /api/agent/round?player=..&guess=1&wager=1000000` with payTo set → 402 and `PAYMENT-REQUIRED` header present and decodable to `stellar:testnet`/`$0.01`/payTo. Adjust stub shape from actual error if needed.

- [ ] Write failing tests, run `cd backend && npm install && npm test` (after dep bump) and confirm FAIL.
- [ ] Implement files, run `npm test` until green.
- [ ] Commit `feat(backend): x402 agent round ticket API`.

## Task 2: Cloudflare Worker entry and KV deployment

**Files:** `backend/worker.mjs`, `backend/wrangler.jsonc`, `backend/package.json`, `.env.example`.
**Covers:** hosting decision; readiness for live verification.
**Interfaces:**
- `wrangler.jsonc`: `name: "trueroll-orbit-api"`, `main: "worker.mjs"`, `compatibility_date: "2026-12-15"`, `compatibility_flags: ["nodejs_compat"]`, `vars: { CONTRACT_ID: "<real testnet id>", STELLAR_RPC_URL: "https://soroban-testnet.stellar.org", CORS_ORIGIN: "https://ayinkxlab.github.io,http://localhost:5173", X402_NETWORK: "stellar:testnet", X402_PRICE: "$0.01", X402_FACILITATOR_URL: "https://www.x402.org/facilitator" }`, `kv_namespaces: [{ binding: "AGENT_KV", id: "<created id>" }]`, `observability.enabled: true`, `workers_dev: true`. CONTRACT_ID filled in Task 5 after deploy; secret `AGENT_X402_PAY_TO` set with `wrangler secret put`, never in jsonc.
- `worker.mjs`: ESM; `createRequire` loads `./src/app.js` and `./src/agentTickets.js`; first request creates `http.createServer(app)` (once, memoized) and `server.listen(8080)`; copy text bindings from `env` into `process.env`; `createApp({ tickets: env.AGENT_KV ? createKvTicketStore(env.AGENT_KV) : undefined })`; `export default { fetch(request, env) { ... return handleAsNodeRequest(8080, request) } }`.
- `package.json` scripts: `"worker:dev": "wrangler dev"`, `"deploy": "wrangler deploy"`; devDependency `wrangler` optional (npx is fine — do not add if npx works).

- [ ] `npx wrangler kv namespace create AGENT_KV` and put id in config.
- [ ] Start `npx wrangler dev --local --port 8787`, `curl http://localhost:8787/health` → 200 JSON, `/api/agent/info` → 200 with `enabled:false` without payTo, `/api/agent/round` → 503; stop server.
- [ ] `npx wrangler deploy`; curl deployed `https://trueroll-orbit-api.<subdomain>.workers.dev/health`. Capture `<subdomain>` from deploy output.
- [ ] Commit `feat(backend): serve API on Cloudflare Workers with KV ticket store`.

## Task 3: Demo agent (`agent/`)

**Files:** `agent/package.json`, `agent/agent.mjs`, `agent/lib.mjs`, `agent/lib.test.mjs`, `agent/README.md`, `agent/.env.example`.
**Covers:** acceptance criterion 3 (script half).
**Interfaces:**
- `agent/lib.mjs`: `parseAgentConfig(env)` → validates `AGENT_SECRET` starts with `S`, `API_URL` http(s) without trailing slash, `ROUNDS` positive int (default 1), `GUESS` int 1–6 (default 4), `WAGER_STROOPS` int ≥ 1_000_000 (default 1_000_000), `X402_NETWORK` must equal `stellar:testnet` (throw otherwise). `gameIdFromResult(txResponse)` extracts u64 return value from `resultMetaXdr` (`scValToNative`), throws if missing.
- `agent/agent.mjs`: signer `createEd25519Signer(AGENT_SECRET, "stellar:testnet")`; x402 client registered `"stellar:*"` with `new ExactStellarScheme(signer, { url: RPC_URL })`; per round: unpaid GET → build payment payload → clone tx fee `"1"` (quickstart snippet) → encode `PAYMENT-SIGNATURE` → paid fetch; require 200 JSON ticket; assert `ticket.player === signer.address`; sign `new Transaction(ticket.placeBetXdr, Networks.TESTNET)` with `Keypair.fromSecret`, `server.sendTransaction`, poll `getTransaction` until SUCCESS/FAILED (timeout ~60s), parse gameId; build reveal tx `reveal_player(player, gameId, secret bytes)` via `TransactionBuilder(await server.getAccount(player))` + `server.prepareTransaction`, sign, send, poll; print settlement response, tx hashes, roundId, gameId; poll `GET ${API_URL}/api/game/${gameId}` until `status === "Settled"` (house bot runs ≤5 min) and print payout/roll; non-zero exit on any failure without printing `AGENT_SECRET`.
- `agent/lib.test.mjs`: node:test for parseAgentConfig (rejects mainnet/network mismatch, bad guess, bad secret; defaults) and gameIdFromResult on a constructed meta XDR if feasible or fixture.
- `agent/README.md`: prerequisites (funded testnet account with XLM, USDC trustline via Stellar Lab, testnet USDC from Circle faucet), commands, env table, safety note (testnet only, x402 fee non-refundable).

- [ ] Write `lib.test.mjs`, run `cd agent && npm install && npm test` (fails first), implement `lib.mjs`, tests pass.
- [ ] Implement `agent.mjs`, `npm start` fails clearly with missing env (no crash dump of secret).
- [ ] Commit `feat(agent): x402 demo agent for TrueRoll Agent Mode`.

## Task 4: Frontend Agent Panel

**Files:** `frontend/src/lib/api.js`, `frontend/src/components/AgentPanel.jsx`, `frontend/src/components/AgentPanel.test.jsx`, `frontend/src/App.jsx`, `frontend/.env.example`.
**Covers:** acceptance criterion 5.
**Interfaces:**
- `api.js`: `export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:3001").replace(/\/$/, "");`
- `AgentPanel.jsx`: props `{ apiUrl = API_URL, pollMs = 5000 }`; on mount fetch `${apiUrl}/api/agent/info` then every `pollMs` fetch `${apiUrl}/api/agent/rounds`; render section "Agent Mode (x402)": explanation (non-custodial: agent pays testnet USDC per round via HTTP 402, signs with its own key, house bot settles), price/network/token id from info, copyable command `cd agent && npm install && AGENT_SECRET=<testnet-secret> API_URL=${apiUrl} npm start`, recent rounds table/list (player truncated, guess, wager, status, age) or "No agent rounds yet"; on fetch error show muted "Agent API unavailable" without throwing. Never render any field named `secret`, `playerSecret`, `placeBetXdr`.
- `App.jsx`: render `<AgentPanel />` below the game.
- `.env.example`: describe `VITE_API_URL` as the Cloudflare Worker URL (no trailing slash).
- Tests (Vitest + Testing Library, mock `global.fetch` and fake timers like existing tests): renders price/network and command; renders rounds from mocked `/api/agent/rounds`; polls again after 5s; hides info on non-ok response (shows unavailable); asserts no `secret` string rendered even if API incorrectly includes it.

- [ ] Write tests, run `cd frontend && npm test` (new tests FAIL), implement, run `npm test`, `npm run lint`, `npm run format:check`, `npm run build`.
- [ ] Commit `feat(frontend): Agent Mode panel with live agent rounds`.

## Task 5: Testnet contract, house bot, live deploy wiring

**Files:** `.github/workflows/pages.yml`, `README.md`, `backend/wrangler.jsonc` (CONTRACT_ID).
**Covers:** acceptance criteria 3 (on-chain half) and 6.
Steps:
- [ ] Build wasm (`cd contract && cargo build --target wasm32v1-none --release`), deploy with `node scripts/deploy-testnet.mjs` (fresh throwaway or env keys). Capture `CONTRACT_ID`, house address, `HOUSE_SECRET` (do not commit; keep in local temp note for user).
- [ ] `gh variable set CONTRACT_ID`, `STELLAR_RPC_URL`, `API_URL`; `gh secret set HOUSE_SECRET` for AyinkxLab/trueroll-orbit.
- [ ] Update wrangler.jsonc CONTRACT_ID and redeploy Worker; set `AGENT_X402_PAY_TO` (new testnet keypair G-address that has a USDC trustline and is funded with XLM via friendbot) via `wrangler secret put AGENT_X402_PAY_TO`; verify `/api/agent/info` shows enabled:true and `/api/agent/round` returns 402 with `PAYMENT-REQUIRED`.
- [ ] Trigger `gh workflow run house.yml`, confirm success and house commit exists (`/api/house` on Worker returns acceptingBets true).
- [ ] Update pages.yml with `VITE_API_URL: ${{ vars.API_URL }}`, commit/push, confirm Pages deploy succeeds and live page loads.
- [ ] Create a funded agent testnet keypair with USDC trustline; if testnet USDC can be obtained programmatically, run `cd agent && AGENT_SECRET=... API_URL=<worker-url> ROUNDS=1 npm start`; record x402 settlement tx, place_bet tx, reveal_player tx, house reveal/payout tx and gameId. If Circle faucet requires a browser, stop and report the exact remaining manual step to the user rather than faking hashes.
- [ ] README: add "Full Orbit changes" section (Agent Mode, x402 price/network/token, Worker URL, KV, demo agent command/env, recorded tx hashes/live links, note baseline provenance already present). Commit `docs: document Agent Mode deployment and testnet run`.

## Task 6: Dependency/security gates and final verification

**Covers:** quality gates; Dependabot debt (2 critical, 4 moderate on default branch).
Steps:
- [ ] `cd backend && npm audit`, `cd frontend && npm audit`, check contract `cargo audit` via CI; fix prod-relevant advisories by `npm audit fix`/bumps without breaking tests (if a critical has no fix, record it in README Security with mitigation).
- [ ] Run full local gates: backend `npm test`; frontend `lint`, `format:check`, `test`, `build`; agent `npm test`; `npx wrangler deploy --dry-run` compiles worker.
- [ ] Push all commits; `gh run list --limit 5` until CI, Pages, House bot workflows succeed; `gh api repos/AyinkxLab/trueroll-orbit/dependabot/alerts` remaining count.
- [ ] Live smoke: `curl https://<worker>/health`, `/api/house` acceptingBets true, `/api/agent/info` enabled true, unpaid `/api/agent/round?player=G...&guess=1&wager=1000000` → 402 with `PAYMENT-REQUIRED`; live Pages URL 200 and Agent Panel visible (fetch built JS or gh-pages HTML sanity check).
- [ ] Commit `fix: resolve dependency advisories` (or docs note) and confirm clean `git status`.
