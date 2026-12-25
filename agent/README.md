# TrueRoll Agent Mode demo agent

A small headless agent that plays TrueRoll rounds through the x402 "Agent Mode" API.
It pays the 0.01 testnet USDC round fee with x402, receives a non-custodial round
ticket (commit + prepared `place_bet` XDR), signs and submits both bets locally with
its own key, and waits for the house bot to settle the round.

Testnet only. Nothing here is audited, real-money or financial advice.

## Prerequisites

1. A Stellar testnet keypair whose secret starts with `S`. Generate one with
   `stellar keys generate --network testnet my-agent` or Stellar Lab.
2. Testnet XLM on that account: https://lab.stellar.org/account/fund (also lets you
   create the USDC trustline on the fund page).
3. Testnet USDC on that account: https://faucet.circle.com (choose Stellar Testnet).
4. A running Agent Mode API. The deployed Worker is used by default:
   `https://trueroll-orbit-api.ayinkx.workers.dev`. For local development use
   `http://localhost:3001` with `AGENT_X402_PAY_TO` set in `backend/.env`.

## Run

```bash
cd agent
npm install
cp .env.example .env   # then set AGENT_SECRET
npm start
```

Or inline:

```bash
AGENT_SECRET=S... npm start
```

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `AGENT_SECRET` | yes | - | Testnet secret key that pays the x402 fee and signs bets |
| `API_URL` | no | deployed Worker | Agent Mode API base URL |
| `ROUNDS` | no | `1` | How many rounds to play |
| `MODES` | no | `exact` | Comma list of modes cycled across rounds: `exact, low, high, sum, coin, war, rps, plinko, wheel, crash, mines, lotto` |
| `GUESS` | no | per-mode default | Overrides the guess for every mode (for example `4` for exact, `20` for crash) |
| `WAGER_STROOPS` | no | `1000000` | Bet size in stroops (default 0.1 XLM = 1000000) |
| `X402_NETWORK` | no | `stellar:testnet` | Must stay `stellar:testnet` |
| `STELLAR_RPC_URL` | no | testnet RPC | Soroban RPC endpoint |
| `SETTLE_TIMEOUT_MS` | no | `360000` | How long to wait for house settlement |

Each round prints one JSON line with the x402 settlement response, the
`place_bet` transaction hash, the `reveal_player` transaction hash, the game id
and the final roll/payout once the house bot has revealed.

## How the payment works

- `GET /api/agent/round?player=G...&guess=4&wager=1000000` first returns HTTP 402
  with a `PAYMENT-REQUIRED` header (exact scheme, `$0.01`, `stellar:testnet`, testnet
  USDC).
- The agent signs a SEP-41 USDC transfer authorization, retries with
  `PAYMENT-SIGNATURE`, and the facilitator verifies and settles it to the server's
  `payTo` address.
- The 200 response is a round ticket. The secret never leaves the agent; the server
  only sees the sha256 commit. The agent signs and submits `place_bet` and
  `reveal_player` itself, so the server never holds player funds or keys.

## Tests

```bash
npm test   # node --test, covers config validation and game matching
```
