# TrueRoll

A provably fair dice game on Stellar. Players bet on a number from 1 to 6; the result comes from
combining a player secret and a house secret with a commit-reveal scheme, so neither side can change
the roll after the bet is placed.

| Part | What works |
| --- | --- |
| `contract/` | Escrow, house commit, both reveals, roll, 5x payout, 24h refund, events, TTL bumps, 29 tests |
| `backend/` | Express API over Soroban RPC: health, house state, a game by id, stats, history, plus paid x402 Agent Mode tickets; deploys to Cloudflare Workers |
| `frontend/` | Real Freighter connect, `place_bet` and `reveal_player` calls, polling, refund button, Agent Mode panel |
| `agent/` | Headless demo agent that pays the x402 round ticket and plays a full round on testnet |
| `backend/scripts/house.mjs` | House bot that rotates its commitment and reveals games waiting on the house |

The roll is only decided once the house reveals, so a player cannot see the outcome before committing.
The contract is unaudited testnet software; see [Security](#security).

## Provenance

The initial commit imports the TrueRoll baseline (MIT, © 2026 Ayinkx). Everything described in this
README as of the import is that existing baseline; new work built for Stellar Hacks: Full Orbit is
dated in git history from 2026-12-15 onward and is listed under "Full Orbit changes" in this README.

## How the game works

1. The house commits: `house_commit` stores `sha256(house_secret)` on the contract. Bets are refused
   while no commitment is stored, which is how the game pauses between rotations.
2. The player picks a number and a wager, hashes a random 32-byte secret and calls `place_bet`. The
   contract checks the guess (1–6) and the minimum bet, then moves the wager into escrow.
3. The player calls `reveal_player` with the secret. The contract checks `sha256(secret)` against the
   commitment from step 2.
4. The house calls `reveal_house` with its secret. The contract checks it against the stored commitment,
   derives the roll and settles:
   - `seed = first_four_bytes(player_secret) XOR first_four_bytes(house_secret)`
   - `roll = (seed % 6) + 1`
   - a correct guess pays `bet × 5` from the contract balance; a wrong one pays nothing.
5. If the house never reveals, the player can call `refund` after 24 hours and get the wager back.

The house bot derives its secrets from one seed (`sha256(HOUSE_SECRET:i)`) and, whenever a run
reveals at least one game, commits to index `i + 1` so a revealed secret is never reused. Quiet runs
leave the commitment unchanged, which keeps the deterministic index budget for real reveals.

## Stack

| Layer | Technology |
| --- | --- |
| Contract | Rust, Soroban SDK 25, built for `wasm32v1-none` (Rust 1.84+) |
| Backend | Node.js 20, Express 4, `@stellar/stellar-sdk` 17, Jest + Supertest |
| Frontend | React 18, Vite 5, Tailwind CSS 3, Freighter, `@stellar/stellar-sdk` 17 |
| CI | GitHub Actions: contract format/clippy/tests/wasm build, frontend build, backend tests, gitleaks, house bot, Pages |

## Layout

```
contract/    Soroban contract (src/lib.rs, src/test.rs)
backend/     Express API (src/app.js, src/services/contract.js, src/agentRoutes.js, src/agentTickets.js, worker.mjs, wrangler.jsonc)
backend/scripts/  house.mjs (settles games), deploy-testnet.mjs, smoke-testnet.mjs
frontend/    Vite app (src/App.jsx, src/lib/contract.js, src/components/WalletButton.jsx, src/components/AgentPanel.jsx)
agent/       x402 demo agent (agent.mjs, lib.mjs, README.md)
```

## Quick start

```bash
# contract
cd contract
rustup target add wasm32v1-none
cargo test
cargo build --target wasm32v1-none --release

# deploy to testnet (prints the contract id and the house secret)
cd ..
node backend/scripts/deploy-testnet.mjs --fresh

# backend (local)
cd backend
cp .env.example .env      # CONTRACT_ID, STELLAR_RPC_URL, PORT, optional AGENT_X402_PAY_TO
npm install
npm test
npm start                 # http://localhost:3001

# backend (Cloudflare Workers, needs `npx wrangler login` once)
npx wrangler kv namespace create AGENT_KV   # then paste the id into wrangler.jsonc
npx wrangler deploy

# frontend
cd ../frontend
cp .env.example .env      # VITE_CONTRACT_ID, VITE_SOROBAN_RPC_URL, VITE_NETWORK_PASSPHRASE, VITE_API_URL
npm ci
npm run dev               # http://localhost:5173

# demo agent (testnet keypair with XLM + testnet USDC, see agent/README.md)
cd ../agent
npm install
cp .env.example .env      # AGENT_SECRET
npm start
```

The live app is at <https://ayinkxlab.github.io/trueroll-orbit/>. Its API is the Cloudflare Worker
at <https://trueroll-orbit-api.ayinkx.workers.dev>; the Worker cron settles waiting games every
minute and draws the Daily Draw. The GitHub house-bot workflow (`house.yml`) is a manual/dispatch
fallback and needs the `HOUSE_SECRET` repository secret plus the `CONTRACT_ID` and `STELLAR_RPC_URL`
repository variables.

## Game modes and play features

- **Dice:** **Exact 1-6** (5x), **Low 1-3 / High 4-6** (1.9x) and **Two-dice Sum 2-12** (odds table, ~96% RTP).
- **Arcade:** **Coin Flip** (2x), **Higher / Lower** card war (2x, ties push), **Rock Paper Scissors** (2.9x, ties push),
  **Plinko** (8 rows, bins 0.4x-13x), **Lucky Wheel** (12 segments, up to 3x), **Crash** (pick a 1.5x-10x cash-out target;
  win if the crash point reaches it, 97% RTP), **Mines** (pick 3 safe tiles on a 5x5 board with 5 mines, 1.9x) and
  **Lucky 100** (pick 0-99, pays 90x).
- Every outcome is derived deterministically from XOR of the committed player and house secrets, so all games share the
  same commit-reveal fairness model (no extra house trust, no oracle).
- **Separate XLM and USDC tables.** The home page has an XLM / USDC table switch; feed, leaderboard, stats, wallet view, jackpot and win streak are all scoped to the active table. On-chain each bet token has its own jackpot (`get_jackpot(token)`) and its own per-player win streak (`get_streak(token, player)`), so the two tables never share a pot.
- **Jackpot**: 2% of every losing bet on a table goes into that table's pot; three wins in a row in any game mode on the same player and table takes it automatically inside `reveal_house` (paid on-chain in the table's token with the normal payout). Ties/pushes keep the streak, losses reset it. The streak shown in the UI is read from the contract's `get_streak`.
- **Animated 3D dice** (dice modes) and animated arcade result stages (coin, cards, plinko board, wheel, rocket, mines grid),
  synthesized sound effects, win confetti, share-result button.
- **Live players feed**, **top-players leaderboard** and **auto-roll** (run 2, 3 or 5 rounds with one click).
- Agent Mode (x402) accepts `mode=exact|low|high|sum|coin|war|rps|plinko|wheel|crash|mines|lotto` on
  `GET /api/agent/round`.
## Full Orbit changes (built 2026-12-15 onward)

Everything below is new work added for Stellar Hacks: Full Orbit on top of the imported baseline.

### Agent Mode: non-custodial x402 round tickets

- `GET /api/agent/round?player=G...&guess=1..6&wager=<stroops>` is a paid endpoint returning HTTP
  402 until the caller pays `$0.01` of testnet USDC (`stellar:testnet`, exact scheme, settled through
  `https://www.x402.org/facilitator`). After settlement it returns a round ticket: a random player
  secret, its sha256 commit, and a prepared unsigned `place_bet` transaction XDR. The agent signs and
  submits `place_bet` and `reveal_player` with its own key; the server never holds player keys or funds.
- Free endpoints: `GET /api/agent/info`, `GET /api/agent/rounds` (latest 50 ticket summaries, no
  secrets), `GET /api/agent/round/:roundId` (ticket recovery while it is stored).
- Tickets are stored in the `AGENT_KV` Cloudflare KV namespace with a 24 hour TTL
  (`backend/src/agentTickets.js`), falling back to a capped in-memory Map when no KV binding is passed
  (local development and tests). Tickets contain the player secret, so `GET /round/:id` returns it to
  whoever knows the random UUID; the feed and frontend never include secrets.
- Web UI: the "Agent Mode (x402)" panel at the bottom of the live app shows the price, network, fee
  token, a copyable demo-agent command and recent agent rounds polled every 5 seconds.
- Demo agent: `agent/agent.mjs` (`cd agent && npm install && AGENT_SECRET=S... npm start`). It uses
  `@x402/fetch` + `@x402/stellar` to pay the 402 challenge, then signs both contract calls locally.
  `MODES=exact,plinko,crash,mines,coin ROUNDS=5` cycles one round through each mode (each mode has a
  valid default guess; `GUESS` overrides it). See `agent/README.md` for the testnet USDC faucet and
  trustline prerequisites.

Environment variables for the Agent Mode API (Worker vars/secrets or `backend/.env`):

| Variable | Default | Notes |
| --- | --- | --- |
| `AGENT_X402_PAY_TO` | unset | Worker secret / env: Stellar address receiving testnet USDC; endpoint returns 503 until set |
| `X402_NETWORK` | `stellar:testnet` | Testnet only |
| `X402_PRICE` | `$0.01` | Price per round ticket in testnet USDC |
| `X402_TOKEN_CONTRACT` | testnet USDC `CBIELTK6...QDAMA` | SEP-41 asset used by the exact scheme |
| `X402_FACILITATOR_URL` | `https://www.x402.org/facilitator` | Coinbase testnet facilitator |
| `AGENT_MIN_WAGER_STROOPS` | `1000000` | Minimum round wager (1 XLM) |
| `CONTRACT_ID` | - | Deployed TrueRoll contract the tickets target |

### Testnet deployment

- Contract: `CBHHDDVQB7SSJCRCXZH5WAMF6XJFDB2YEAW6MTDLFIAAT7FOB3SEN443` (testnet, deployed
  2026-12-21 from `contract/` with per-token jackpot/streak and the Lucky-draw fix, house account
  `GDAKAA7DNBKNJUCV7PWT5PCQ3CASOE7AD77AIA44GPNVACYE7HL646P6`, 4000 XLM and 0.72 testnet USDC
  bankroll; USDC token registered by tx `ad3a6d1ed65f59eff9741aa6121a99b9d391acf9d1e2cd96e7bed8d39fb3c12b`,
  USDC funding tx `323c2e591eecc4291e8e1ca6d9953945542b7ba739eba41c2779134a9b9fa566`).
  Earlier contracts `CBSPFB4E...` and `CCRC6SLT...` are superseded. `/api/house` returns
  `jackpots: { xlm, usdc }` plus the legacy `jackpotStroops` (XLM pot).
- API: <https://trueroll-orbit-api.ayinkx.workers.dev> (Cloudflare Worker with
  `AGENT_KV`, `AGENT_X402_PAY_TO = GARBXO4W5M7R5MWKQEXE4UYEC4SVFDWCPEIZMQCU3B3UDEV4XYEIPP5`,
  `HOUSE_SECRET`, cron `* * * * *`).
  `/health`, `/api/house` (`acceptingBets: true`), `/api/agent/info` (`enabled: true`) and the unpaid
  402 challenge are live; the deployed config lives in `backend/wrangler.jsonc`.
- Live app: <https://ayinkxlab.github.io/trueroll-orbit/> with `VITE_API_URL` built from the
  `API_URL` repository variable (`https://trueroll-orbit-api.ayinkx.workers.dev`).

### Verified end-to-end agent rounds (testnet, 2026-12-21, current contract)

The [Agent round proof workflow](.github/workflows/agent-round.yml) creates a throwaway testnet
agent, funds it with `0.1` testnet USDC (trustline tx `378981b723492fc7229168600f6c43da73d1a0df674f015cdee29a097c096e9d`,
USDC transfer tx `55e900ffed77aa92ed91add065504b28d16f4d5028dff66a9e498c7bc52c3107`), and runs
`agent/agent.mjs` for five rounds, one per game family. All five paid the x402 fee with testnet
USDC, signed `place_bet` and `reveal_player` locally, and were settled by the house bot
([run 50764453609](https://github.com/AyinkxLab/trueroll-orbit/actions/runs/50764453609), agent
`GDIIQTF3NM5P4NUWBO4OEKEM2D5NY3JVNQSDVZ6I7OAMOGC2IXAM6OTD`, on contract
`CBHHDDVQ...`):

| Game | Mode | x402 settlement tx | place_bet tx | reveal_player tx | Result |
| --- | --- | --- | --- | --- | --- |
| #1 | exact | `713ada1b3db593073ea3041aad6158fe35f4bc7fa9ce692c34a51b284bb037e4` | `2bfea70d0be3b9300c18e0dd3e0588d5caacf3c06af89620e80dd5c07727efaf` | `5b312a607199cc281b77116eb84785b34030a4454bead35ea7d99330377b275a` | roll 1, lost |
| #2 | plinko | `64a54505bd8949ddcc9f1281205e49330e705d8e46d2c3b5676fff9b5e08c6a2` | `1ce50d73809b21bdb086b07ffd508b1790d4a1b0b1076a695e9bc632852bcf1f` | `4ba800ffb896a1d5ef06884115c3621a90b3f5e242beacf9ffdc851b8856a4c0` | won 0.07 XLM |
| #3 | crash | `174df4be942cec0a903bb022128d4b66a0282bdbdce7349bb2a8989435a70eb1` | `2feda76b36bae925faf1c5df0d8f86eab0d986aef921f359d5a3501ddc894534` | `647f71bb796044d8ae10df6ed26bbf107ac8865847c797c55171557f7386c0db` | won 0.2 XLM |
| #4 | mines | `561777a621aaec69ea8295bfc4fd26abb74f61c8f524715c0f0d24f188e97254` | `d1266a791440972757aec836877bc252864c91d7d44a6d0e8b0542d8744e2c57` | `07273559b11dd0024b5bf1b8a06253243f846efba68f496657bef6a46303514e` | won 0.192 XLM |
| #5 | coin | `31aed64f0ab919074152033ba952227685fb1ec0b87068d6d4a474c5ecad5124` | `741c1517ec768cabced229eb1962e6633bcb32d43a2d4d5881edb6748055ac96` | `ad9d27fed8697bd46d259baa620d284dd9b33f13eabc3b1c3a394b02a2ad78ee` | roll 1, lost |

Open any hash at `https://stellar.expert/explorer/testnet/tx/<hash>`; `GET /api/game/1` through
`/api/game/5` and `GET /api/agent/rounds` show the same rounds without secret material.

Earlier runs on the superseded `CBSPFB4E...` contract (`GCJIQOSTNMYWHZOQN3PFSSWUHX3OF2ZYFDZ3Y5XYCFDU6XKSXT32BAIC`,
[run 50706064403](https://github.com/AyinkxLab/trueroll-orbit/actions/runs/50706064403)) and on
2026-12-15 on the first testnet deployment (`GCFI35DBNFH7YT6X227DZKU6RLTV7BW56XZBUENV4T7ZLX2HTE4D2UJN`,
ticket `9650646e-0200-4b62-9ba7-799b3316d8fd`, x402 tx `a5a254179a9aa2113f3c065be740b69d7082913617d4f773c4d868d0d05bdda2`)
followed the same flow.

## Troubleshooting

### Wallet not detected

- **Symptom:** The connect button displays **Install Freighter** instead of connecting.
- **Cause:** The [Freighter](https://www.freighter.app/) browser wallet extension is missing or disabled.
- **Fix:** Install [Freighter](https://www.freighter.app/), create or unlock an account, and reload the page.

### Wrong network

- **Symptom:** Signing or submitting a bet fails with a network or transaction error.
- **Cause:** Freighter is set to a different Stellar network than `VITE_NETWORK_PASSPHRASE` (which defaults to Stellar Testnet).
- **Fix:** Switch Freighter to **Testnet** (or set `VITE_NETWORK_PASSPHRASE` in `frontend/.env` to match your target network) and retry.

### Missing contract id

- **Symptom:** The app throws `VITE_CONTRACT_ID is not set. Copy .env.example to .env and fill it in.` when interacting with the contract.
- **Cause:** `frontend/.env` is missing or `VITE_CONTRACT_ID` is empty.
- **Fix:** Copy `frontend/.env.example` to `frontend/.env`, set `VITE_CONTRACT_ID` to your deployed contract id, and restart `npm run dev`.

### House reveal delayed

- **Symptom:** A game stays on **Waiting for house reveal** after your player reveal succeeds.
- **Cause:** The Worker cron settles waiting games once a minute; in local development the
  [house bot](.github/workflows/house.yml) or `backend/scripts/house.mjs` must run instead.
- **Fix:** Wait about a minute for the Worker cron, or run `HOUSE_SECRET=... node backend/scripts/house.mjs` locally. If the house still has not revealed after 24 hours, you can claim a `refund`.

## Contract interface

| Function | Arguments | Returns |
| --- | --- | --- |
| `initialize` | `house: Address`, `token: Address` | `Result<(), DiceError>` |
| `house_commit` | `house: Address`, `commit: BytesN<32>` | `Result<(), DiceError>` |
| `place_bet` | `player: Address`, `bet_amount: i128`, `player_guess: u32`, `player_commit: BytesN<32>` | `Result<u64, DiceError>` |
| `reveal_player` | `player: Address`, `game_id: u64`, `player_secret: BytesN<32>` | `Result<(), DiceError>` |
| `reveal_house` | `house: Address`, `game_id: u64`, `house_secret: BytesN<32>` | `Result<u32, DiceError>` |
| `refund` | `player: Address`, `game_id: u64` | `Result<(), DiceError>` |
| `get_game` | `game_id: u64` | `Option<Game>` |
| `get_game_count` / `get_house` / `get_token` | - | `u64` / `Address` / `Address` |
| `get_house_commit` | - | `Option<BytesN<32>>` |
| `payout_multiplier` | - | `i128` (5) |
| `max_bet` | - | `i128` (1,000 XLM) |

`Game` carries the id, player, bet, guess, both commitments, status, roll, payout and timestamp.
Status is one of `WaitingForPlayerReveal`, `WaitingForHouseReveal`, `Settled` or `Refunded`.

Amounts are in stroops (1 XLM = 10,000,000 stroops). Bets are between 0.1 and 1,000 XLM.

## Checks

```bash
cd contract && cargo fmt --all -- --check && cargo clippy --all-targets --all-features -- -D warnings && cargo test
cd frontend && npm ci && npm run lint && npm run format:check && npm test && npm run build
cd backend  && npm ci && npm test
```

CI runs the same commands plus a wasm release build and a gitleaks scan.

## Security

Please report vulnerabilities privately through GitHub's security advisories; see [SECURITY.md](SECURITY.md).
This is unaudited testnet software. Do not put real funds behind it. The house bot is a scheduled job,
so a game can wait up to about five minutes for the house reveal (see [Troubleshooting](#house-reveal-delayed)).

## Contributing

Issues are labelled by area and difficulty. [CONTRIBUTING.md](CONTRIBUTING.md) covers the workflow.
New here? Filter for [`good first issue`][gfi] — comment on an issue to claim it, no permission needed.

[gfi]: https://github.com/AyinkxLab/trueroll-orbit/labels/good%20first%20issue

## License

MIT, see [LICENSE](LICENSE).



## Architecture

```mermaid
flowchart LR
  P[Player browser<br/>React + Vite + Varial] -->|place_bet / reveal_player| C[Soroban contract<br/>commit-reveal + escrow]
  A[x402 Agent CLI<br/>agent/agent.mjs] -->|HTTP 402 USDC ticket| W[Cloudflare Worker<br/>Express API + KV]
  W -->|read games / build ticket| C
  P -->|RPC reads| C
  P -->|stats, feed, leaderboard| W
  T[Worker cron every minute] -->|reveal_house, settle| C
  T -.->|fallback workflow_dispatch| B[House bot GitHub Action]
  B -->|reveal_house, settle| C
```

The contract is the source of truth for bets, secrets and payouts. The Worker only reads chain
state, serves feed/leaderboard stats and mints non-custodial agent tickets; it never holds player
keys. The house bot is a distinct key that commits and reveals the house secret.

## Interface and verification tooling

- **Fairness page** in the app: "How fairness works" cards plus a *Verify a game* form. Enter a
  game ID and the two revealed 32-byte secrets (hex). The browser re-hashes both against
  `player_commit` / `house_commit` and recomputes the dice from the XOR of the secrets.
- **Node verifier**: `VERIFY_SOURCE=<funded-testnet-G-address> CONTRACT_ID=<id> node backend/scripts/verify-game.mjs <gameId> <playerSecretHex> <houseSecretHex>`
  reads `get_game` from testnet RPC and checks the same equations from the command line.
- **UI shell**: left sidebar (Play, Games, Feed, Leaders, Agent Mode, Fairness), mobile bottom tab
  bar, wallet status card with copy / explorer / Friendbot / disconnect, live protocol stats bar,
  daily challenge card, toast notifications, "My games" feed filter, canvas share-card PNG and
  reduced-motion support.
- **Submission pack**: `docs/submission.md` holds the DoraHacks Build description and a 2–3 minute
  demo video script.

> Note: the "Verified on testnet" transactions below were captured on earlier testnet contract
> builds as labelled in each section; the current contract is
> `CBHHDDVQB7SSJCRCXZH5WAMF6XJFDB2YEAW6MTDLFIAAT7FOB3SEN443` (see the agent-round proof table above).

## Screenshots

| Play | Games lobby |
| --- | --- |
| ![Play page](docs/screenshots/play.png) | ![Games lobby](docs/screenshots/games.png) |

| Fairness verifier | Agent Mode |
| --- | --- |
| ![Fairness verifier](docs/screenshots/fairness.png) | ![Agent Mode](docs/screenshots/agent.png) |

| Leaders |
| --- |
| ![Leaders](docs/screenshots/leaders.png) |

## Daily Draw

One shared pot per UTC day. Enter with 1 testnet XLM (native payment to the house account with
memo `dd:YYYY-MM-DD`). The Worker verifies the payment on Horizon, records the wallet in KV, and
at 20:00 UTC draws one winner from the day's entries using a keyed SHA-256 seed and pays the pot
(minus a 1 XLM network-fee reserve) from the house account. One entry per wallet per day; the
Worker cron checks every minute whether a draw is due. Routes: `GET /api/lottery` and
`POST /api/lottery/enter?player=G...&tx=<hash>&house=G...`.

## Security notes

- **Unaudited testnet software.** Play money only; do not send real funds to any address here.
- **Keys.** The house keypair (`HOUSE_SECRET`, Worker secret + GitHub secret) commits and reveals
  the house secret and pays Daily Draw winners. It cannot touch player funds beyond settling
  games through the contract's own rules. Player keys never leave the wallet extension; Agent
  Mode tickets are signed by the agent locally.
- **Commit-reveal limits.** The house must stay funded for payouts and must stay online for the
  reveal; if the house does not reveal, players can reclaim their stake with `refund` after
  24 hours. The house secret is derived deterministically from `HOUSE_SECRET` and rotated after
  each settlement run, so an old secret is never reused for new bets.
- **Daily Draw.** Entries are verified on Horizon (source, destination, amount, memo) before
  being stored; a transaction hash can only be used once. The payout is sent by the house account
  and recorded with its tx hash in KV. KV list updates are read-modify-write, acceptable at
  demo traffic.
- **Secrets handling.** No private key, seed or provider token is committed; gitleaks runs in CI
  with an allowlist only for public testnet contract addresses.
- **Known limits.** No mainnet deployment, no third-party audit, Worker in-memory rate limiting
  per isolate, Daily Draw relies on the house account holding XLM for payouts. The USDC table's
  on-chain bankroll is only 0.72 testnet USDC (80% of the house's remaining testnet USDC), so large
  USDC wins can exceed the contract balance until more USDC is funded.
- **Lucky 100 multi-pick draw bounds (fixed).** The earlier contract `CCRC6SLT...` read past the
  32-byte seed when the first five draw candidates collided, so `reveal_house` trapped with
  `HostError: Error(WasmVm, InvalidAction)` on about 1% of seeds (game `#5` on that old contract is
  in that state and was refundable after 24h; the house bot skipped it without blocking the queue).
  The current contract `CBHHDDVQ...` (and the previous `CBSPFB4...`) is built from the fixed source: six in-bounds 4-byte windows
  plus a collision-safe fallback, covered by `lucky_draws_survive_colliding_windows`.
- **Commitment rotation.** The Worker cron now rotates the house commitment only after a run that
  actually revealed a game (and once off the old index-400 cap), so an old revealed secret is never
  reused and the 2000-index budget is spent on real settlements, not idle minutes.

## Path to mainnet

TrueRoll is a testnet demo and none of the following exists yet: a third-party security audit of
the contract and house bot, a licensed operator with jurisdiction and responsible-gambling review,
a solvency/bankroll model and reserve attestation, mainnet USDC liquidity, KMS/HSM custody for the
house key with rotation drills, monitoring and paging for the settle cron and commitment budget,
and real-user tests with money at stake. The repo is structured so those are additions, not
rewrites: the contract is the source of truth, the Worker only builds transactions/reads state, and
the house key can move to a signer service without touching player flows.

## Verified on testnet

> The table and jackpot proof below were captured on the build before `CCRC6SLT...` (identical
> payout rules); the `CCRC6SLT...` round and the older agent round were captured on that contract,
> which is now superseded by `CBSPFB4EP3AN72JFYRRPGAMANI77OQBJVBXKLCQQGHENNXJSR6F7JLMB`. Proofs for
> the current contract are added below as they are captured.
>
> On `CCRC6SLT...`, `place_bet_reveal` settled immediately: `place_bet_reveal` tx `8e92332c5b3340781705a1833d8424935dfeb1e3c6e406479e5b8bdf76e7be56`, house settle txs `2a3ddfa16fa5a2d4d5135406d48ab84ff522bff51b736088657a98e20ff2ade8`, `303931dc175c8c8931499dd54aa552892dcd38fab6600ddac3e9b5453ab64eb3`. 

Captured on 2026-12-16 by `backend/scripts/prove-testnet.mjs`; raw data in `docs/proof.json` and `docs/proof-jackpot.json`. All transactions are on Stellar Testnet and can be opened at
`https://stellar.expert/explorer/testnet/tx/<hash>`.

| Game | Mode | Result | Place bet tx | House reveal tx |
| --- | --- | --- | --- | --- |
| #17 | Exact (guess 1) | roll 4, lost | `e436084657cb38d795410174002f7c7d27534984f69bc0f692998e70b91284bb` | `5c367a7a17852750961a1fa457b130d0f128215177914f5ba6a76f900a1b4028` |
| #18 | Plinko | bin 5, 0.7x | `4a0c5de4318500db1fc42309e14731ae95c0789f24b0af8d80282f14bcdef5f6` | `fee39a4e951d06b9c7509ff3ec06d1f1403141b6df34bc91d705fe1d4f5708b2` |
| #19 | Crash (2.0x target) | crash 4.08x, won 2 XLM | `b57271c0ef9b81f2f382912b54f506ff4eeef1825bae0de4190a2693ac8f4c08` | `4ae07233a6920802ce2350d285c8741e2ebb5d370fe12f08adf4ba198722b7ab` |
| #20 | Mines (tiles 0,1,2) | 0 mines hit, 1.9x | `601a187b1457a81a357add0c44cfa13b9e5cc6dc1ce3b2bcd74d2682b7a58107` | `dd03e61d0a208bed25007f8d8965c7eb533852bf35badf8da87ba1bca90c235d` |

Player reveal txs are in `docs/proof.json` (`revealTx` for each game). Every game above is
`Settled` on-chain.

### Jackpot proof (3 wins in a row)

Player `GCPVYDRY565PB6UHRNSF6UFDBCXV7CWSRPPGM3UO2OKUCPNVM75ECJ33` won Coin Flip games #51, #52
and #53 in a row, taking the accumulated jackpot on top of the normal 2x payout:

- Game #51 win: place `999cba4036dab82977d3313903e3b4547b1d6b7449e5e80cc347181d73b60697`, house reveal `e73761f1db7cba60fd713fb6c448bbafbae2039d7cce857ea855715544e1bbfc`
- Game #52 win: place `cd923a5c676545ede539884a765d8c8bb470b668ac41d1e3879248af6311da90`, house reveal `dc9d37ae82c929fa3916c50212c529f77a8b3ca84856162c485341912680e704`
- **Game #53 jackpot win**: place `faad99ac01f551ec495cebd48e9e75463feab521b2062239649625563e425234`, player reveal `e3dcf26cf0c99d6b1a59c19d839045ac8fe3a2b993ccc9e0f8c5394000f7ada8`, house reveal `1e0c4cb04451899c2bd83f6b8cd56e456f74131ae022a52f095b8e8f737dae38` — payout **23,200,000 stroops (2.32 XLM)** = 2 XLM normal win + 0.32 XLM jackpot.

### Mobile QA

All routes (`#/play`, `#/games`, `#/draw`, `#/feed`, `#/leaders`, `#/agent`, `#/fairness`)
were loaded at a 375 x 812 touch viewport against the live Pages site: no horizontal overflow on
any route. Mobile captures: `docs/screenshots/mobile-play.png`, `docs/screenshots/mobile-games.png`.
