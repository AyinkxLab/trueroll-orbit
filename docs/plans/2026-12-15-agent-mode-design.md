# Agent Mode design (Full Orbit)

Date: 2026-12-15. Status: proposed, awaiting user approval.

## Intent

Let an autonomous agent play a round of TrueRoll without a browser wallet: it pays a
per-round fee in testnet USDC over x402 (HTTP 402), receives an unsigned on-chain
`place_bet` transaction plus the player secret, signs it with its own keypair, and
reveals the secret itself. The house bot settles the round exactly as for human players.
Success: a scripted agent completes a round end-to-end on Stellar testnet, every payment
and bet is visible on-chain, and a visitor can see agent rounds on the site.

## Goals, non-goals

- Goals: x402-paid round ticket, non-custodial agent flow, demo agent script, Agent panel
  on the frontend, docs and tests.
- Non-goals: mainnet, real funds, LLM integration inside the repo, new contract, database,
  changing the game rules or the commit-reveal scheme.
- Anti-goals: the server holding player keys or betting on the player's behalf; refunds of
  the x402 fee (it is a demo fee on testnet); storing secrets in logs.

## Constraints

- 14 days left in the submission window (Dec 15–29, 2026).
- Existing stack: Soroban SDK 25 contract (no change needed), Express 4 CommonJS backend,
  React 18 + Vite frontend, Node 20, `@stellar/stellar-sdk` 17.
- x402 on Stellar v2 `exact` scheme, `stellar:testnet`, USDC contract
  `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (7 decimals). Testnet
  facilitator `https://x402.org/facilitator` (no API key). Packages `@x402/express`,
  `@x402/core`, `@x402/stellar`, `@x402/fetch` at 2.34.0 (dual CJS/ESM; the Express
  middleware can be required from the CommonJS backend).
- Source: https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide
  and https://developers.stellar.org/docs/build/agentic-payments/x402/built-on-stellar
  (checked 2026-12-15).
- Contract entry points are unchanged: `place_bet(player, bet_amount, player_guess,
  player_commit)` and `reveal_player(player, game_id, player_secret)`, both require the
  player's auth.

## Approach

Chosen: **non-custodial round ticket** sold through x402.
Rejected: server-held demo wallet playing for the agent (custody, less honest);
rejected: x402 only gating read-only game data (not really playable).

## Design

Flow:

1. `GET /api/agent/round?guess=4&wager=1000000` hits the x402 middleware
   (`paymentMiddlewareFromConfig`). Without payment: `402` with `PAYMENT-REQUIRED`
   header (price `$0.01` testnet USDC, `payTo` = `AGENT_X402_PAY_TO`).
2. The agent pays with `@x402/fetch` / `ExactStellarScheme`, retries with
   `PAYMENT-SIGNATURE`; the middleware verifies and settles with the facilitator.
3. The handler takes the verified payer address (cross-checked against the `player`
   query param), validates `guess` 1–6 and `wager` within the contract's limits, generates
   a 32-byte `player_secret`, computes `player_commit = sha256(secret)`, simulates and
   assembles an unsigned `place_bet` transaction with `player` as source, and returns:
   `roundId`, `player`, `guess`, `wager`, `secret`, `commit`, `placeBetXdr`,
   `revealArgs` (`player`, `player_secret`), `contractId`, `expiresAt`.
4. The agent signs `placeBetXdr` locally, submits it, reads its `gameId`, builds and
   signs `reveal_player(player, gameId, player_secret)`, submits it. The house bot reveals
   and settles the 5x payout to the agent's wallet.
5. `GET /api/agent/round/:roundId` (free) returns the same ticket while it lives in memory
   so a retrying agent can recover it. `GET /api/agent/info` (free) advertises price,
   network, facilitator status, contract id and limits.

Backend changes (`backend/src/`):

- `agentTickets.js`: in-memory ticket store (Map, capped at 1000 entries, 24h TTL) and
  ticket building helpers (secret generation, commit hash, XDR assembly via the existing
  contract service).
- `agentRoutes.js`: `require` x402 middleware when `AGENT_X402_PAY_TO` is set; otherwise
  `/api/agent/round` returns `503` with a clear message. Adds free `info`, ticket and
  `rounds` endpoints.
- `app.js`: mounts the agent routes; keeps existing read-only routes untouched.
- `agentRounds` feed: latest 50 tickets without secrets (`roundId`, `player`, `guess`,
  `wager`, `createdAt`, `status`), in memory only.

Frontend changes (`frontend/src/`):

- `AgentPanel.jsx` component on the main page: explains Agent Mode, shows the x402
  price/network and a copyable quick-start command, and lists recent agent rounds from
  `/api/agent/rounds` polled every 5s.

New `agent/` directory:

- `agent.mjs`: runnable demo agent (ESM) using `@x402/fetch` and `@stellar/stellar-sdk`;
  env `AGENT_SECRET`, `API_URL`, `ROUNDS`, `GUESS`; pays the fee, signs and submits both
  calls, prints the round, tx hashes and final payout; refuses to run against anything
  other than `stellar:testnet`.
- `README.md`: prerequisites (testnet account with XLM, testnet USDC, USDC trustline),
  commands, and the x402 settlement tx from our own testnet run.

Error handling: invalid query → `400`; missing config → `503`; x402 verify/settle failure
→ handled by the middleware (`402`); RPC simulation failure → `502` and no secret leaked;
ticket expired/unknown → `404`; logs never include secrets.

Tests: Jest + Supertest for ticket generation (secret length, `sha256(secret)` equals the
commit returned), validation, free endpoints, in-memory cap/TTL, 503 when unconfigured,
402 challenge when configured (mocked facilitator). Vitest for `AgentPanel` rendering and
polling.

## Specification

Inputs: `guess` integer 1–6, `wager` integer stroops (min/max of the contract), `player`
Stellar G-address (must match the x402 payer), payment-signature header for settlement.
Outputs: `200` ticket JSON; `402` payment required; `400` invalid input; `404` unknown or
expired ticket; `502` RPC failure; `503` agent mode not configured.

Acceptance criteria:

- [ ] Unpaid `GET /api/agent/round` returns 402 with x402 v2 payment requirements for `stellar:testnet` USDC.
- [ ] A paid request returns a ticket whose `commit` equals `sha256(secret)` and whose `placeBetXdr` is an unsigned Soroban `place_bet` invocation from `player`.
- [ ] The demo agent completes at least one full round on testnet: x402 settlement tx, `place_bet` tx, `reveal_player` tx, house reveal and payout visible on-chain.
- [ ] `GET /api/agent/round/:id` returns a stored ticket without payment and 404 after expiry/eviction.
- [ ] The frontend shows Agent Mode info and recent agent rounds; tests pass; no secret appears in logs, feeds, or the frontend.
- [ ] README has a Full Orbit section with the agent command, env vars (no secrets) and the recorded testnet tx hashes.

## Decisions

- Non-custodial ticket model: agent's own keypair signs both calls. (agent's call)
- Price $0.01 testnet USDC per round; contract unchanged; tickets live in memory only
  (acceptable demo limit, commented as a shortcut). (agent's call)
- Pending user input: public hosting for the backend, or documented local run plus recorded
  testnet tx hashes.

## Sources

- Stellar x402 docs and quickstart: https://developers.stellar.org/docs/build/agentic-payments/x402
  (checked 2026-12-15).
- x402 exact Stellar scheme spec: https://github.com/x402-foundation/x402/blob/main/specs/schemes/exact/scheme_exact_stellar.md
  (checked 2026-12-15).
- Hackathon rules: https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules (fetched earlier).
