# Changelog

## Unreleased

### Added

- Full commit-reveal dice game in the Soroban contract: house commitment, escrowed bets, player and
  house reveals, a 5x payout, a 24h refund path, events, TTL bumps and 13 unit tests.
- Read-only Express API over Soroban RPC with health, house state, a game by id, stats and history,
  covered by Jest and Supertest.
- Real Freighter flow in the front end: place a bet, reveal the player secret, poll for settlement and
  claim a refund when the house does not answer.
- House bot (`backend/scripts/house.mjs`) that rotates the house commitment and reveals games waiting on it,
  scheduled from GitHub Actions.
- Node-only testnet deploy script that uploads the wasm, funds the bankroll and writes the front-end
  environment.
- GitHub Pages workflow for the live demo.

### Changed

- The wasm target is `wasm32v1-none`, which soroban-sdk 25 requires on Rust 1.82+.

### Notes

- Unaudited testnet software; do not put real funds behind it.
