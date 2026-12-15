# Security Policy

## Reporting a vulnerability

Report vulnerabilities privately with GitHub's private vulnerability reporting:
<https://github.com/Stellar-Soroban/trueroll/security/advisories/new>

Please include what the issue is, how to reproduce it, and what an attacker could do with it. If the
report is about the contract, include the function and the sequence of calls.

There is no bug bounty and no paid programme. Reports are handled on a best-effort basis by the
maintainer, usually within a week.

## Scope

In scope:

- `contract/src/lib.rs`: wrong payouts, ability to bypass the commit-reveal check, ability to drain
  escrow, arithmetic overflow.
- `backend/`: leaking `HOUSE_SECRET`, trusting client-supplied bet results, injection through the
  game ids or limits the API accepts.
- `frontend/`: transaction tampering, wallet address spoofing, exposing the player secret before the
  house reveals.
- `backend/scripts/house.mjs`: secret reuse, which would let a player predict the next roll.

Out of scope:

- Anything that requires the testnet RPC to be dishonest.
- Denial of service against a locally run server, or a house reveal that is late because the scheduled
  job was delayed.
- Losing testnet XLM.

## What is already known to be unsafe

- No audit has been performed. Assume the whole repository is untrusted code until the issues
  labelled `security` are closed.
- The house is a single key held by a scheduled GitHub Action; if that key leaks, the holder can
  reveal secrets early and skew rolls.
- Payouts are limited by the XLM balance held by the contract. A large enough win would fail rather
  than overdraw.

## Supported versions

Only the `main` branch is maintained. There are no releases.
