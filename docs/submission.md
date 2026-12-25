# DoraHacks submission pack — Stellar Hacks: Full Orbit

## Build description (Markdown for the DoraHacks form)

**TrueRoll — provably fair dice & arcade betting on Stellar, with an x402 Agent Mode.**

**The problem.** Online dice and arcade betting usually asks players to trust a server that
says the roll was random. On Stellar, commit-reveal and Soroban escrow can replace that trust
with arithmetic anyone can check.

**How it works.** Every round is settled by the Soroban contract. Both sides lock in a secret
first: the house publishes `SHA-256(house_secret)` on chain, and the player's bet commits
`SHA-256(player_secret)`. The app and agent use `place_bet_reveal*`, which takes the raw secret and
has the contract hash it, so a round is two calls (bet, then house reveal). The contract escrows the
stake, the house bot reveals its secret with `reveal_house`, and the outcome is derived from
`XOR(player_secret, house_secret)` — no oracle, no server deciding winners. A browser-side verifier and a Node script re-hash both secrets
against the chain and recompute the dice.

**What's in the app.**
- 14 bet types: Exact 1–6 (5×), Low/High (1.9×), 2-Dice Sum (up to 34×), Coin Flip, Higher/Lower,
  Rock–Paper–Scissors, Plinko, Lucky Wheel, Crash, Mines, Lucky 100, Roulette and Lucky 100
  Multi-Pick (1–5 picks).
- Separate XLM and USDC tables, each with its own on-chain jackpot and per-player win streak. The
  jackpot grows by 2% of losing bets on that table and is paid automatically on three wins in a row
  in any game mode (ties keep the streak, losses reset it). Daily Draw: 1 XLM entry, one winner a
  day at 20:00 UTC, verified against a Horizon payment.
- An animated 3D dice table, synthesized sound, confetti, auto-roll, live feed, leaderboard, daily
  challenge, and a "My games" history.
- **Agent Mode**: AI agents can buy a non-custodial round ticket over HTTP 402 with testnet USDC
  (x402 exact scheme on Stellar). The agent signs `place_bet` and `reveal_player` with its own
  key; the server never holds player funds. A runnable demo agent lives in `agent/`.
- Fairness page with a live verify-a-game tool and a downloadable share card.

**Tech stack.** Rust + Soroban SDK 25 contract (wasm32v1-none), Express API on Cloudflare Workers
with KV ticket storage and a cron trigger, `@x402/*` 2.34 for x402 v2 on Stellar, React 18 +
Vite + Tailwind + Framer Motion + Freighter wallet, Jest + Vitest + Playwright tests,
GitHub Actions CI (contract tests, Clippy, testnet smoke, gitleaks, Pages deploy) and a house-bot
settler.

**Hackathon fit (Stellar Hacks: Full Orbit — 2026 Year in Review).** The project exercises the
year's Stellar priorities end to end: Soroban smart contracts, the audited x402 agent-payments
standard with testnet USDC on mainnet rails, and real user-facing tooling. The imported MIT
baseline (2026-12-15) was only a six-outcome exact-dice game with a read-only API. Everything built
for this hackathon — Agent Mode, the other 13 bet types, XLM/USDC tables, per-token jackpot and win
streak, Daily Draw, the Cloudflare Worker + KV cron, fairness verifier and lime-glass interface — is
in the commit history between 2026-12-15 and the deadline.

**Live links.**
- App: https://ayinkxlab.github.io/trueroll-orbit/
- API: https://trueroll-orbit-api.ayinkx.workers.dev (`/health`, `/api/house`, `/api/agent/info`)
- Contract (Stellar Testnet): `CBHHDDVQB7SSJCRCXZH5WAMF6XJFDB2YEAW6MTDLFIAAT7FOB3SEN443`
- Repo: https://github.com/AyinkxLab/trueroll-orbit

**Status.** Testnet only, play-money XLM and testnet USDC, unaudited. Not a real-money gambling
product. The contract was redeployed on 2026-12-21 with fully separate XLM and USDC tables (per-token
jackpot and per-token win streak), the Lucky 100 Multi-Pick draw fix and USDC bankroll registered;
proofs for the current contract are in the README. Five paid x402 Agent Mode rounds (exact, plinko,
crash, mines, coin) were verified end to end on the current contract via
https://github.com/AyinkxLab/trueroll-orbit/actions/runs/50764453609, and on 2026-12-25 a fresh
11-round Coin Flip run (player `GAXSH7JFX7IOX2X6UTIBU3RRBSSHO2MA6SDNKHXLHVXI2ZZHAIW6MGBP`) settled
every round and won the jackpot on three wins in a row (game #17, 0.214 XLM = 0.2 XLM + 0.014 XLM);
all tx hashes are in the README and `docs/proof-current-contract.json`.

## Demo video script (2–3 minutes)

1. **0:00–0:15 — Hook.** Open https://ayinkxlab.github.io/trueroll-orbit/. Show the lime-glass
   dashboard with live stats, jackpot and the sidebar. One line: "Trust the roll, not the house."
2. **0:15–0:50 — Play a round.** Connect Freighter on Testnet. Pick Exact, choose 4, keep 25 XLM,
   hit Roll. Show the commit step, the 3D dice tumbling, the result card, the toast and the
   row appearing in Roll Feed. If needed open the sidebar and tap Fund with Friendbot.
3. **0:50–1:25 — Variety.** Switch to the Arcade group: spin the Lucky Wheel, drop a Plinko ball,
   pick three Mines tiles, take a Crash target. Point out the potential payout updates and the
   jackpot growing from losing bets.
4. **1:25–2:00 — Fairness.** Scroll to "How fairness works". Paste a game ID and both revealed
   secrets into Verify a game, show it turn green with the recomputed dice. Mention the Node
   verifier script and the on-chain commit hashes.
5. **2:00–2:40 — Agent Mode.** Scroll to Agent Mode, show recent agent rounds and copy the command.
   In a terminal run the demo agent (or show the recorded output) paying 0.01 testnet USDC over
   x402, receiving the non-custodial ticket, signing place_bet and reveal_player, and the house
   bot settling the payout. Show the tx hashes on stellar.expert testnet.
6. **2:40–3:00 — Close.** Show the repo CI badge/README architecture diagram and say what's next
   (mainnet USDC, more agent tools, audit). Note it is unaudited testnet software.

Keep the cursor slow, zoom the browser to 110–125%, and do not show wallets or secrets.
