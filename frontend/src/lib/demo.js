import { SUM_MULTIPLIERS } from "./bet";

const PLINKO = [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13];
const WHEEL = [0, 1.5, 0, 2, 1.2, 0, 3, 0, 1.2, 0, 3, 0];

const randU32 = () => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0];
};

// Local simulation of the on-chain outcome for the no-wallet demo mode.
// Payouts mirror contract/src/lib.rs so the round feels identical.
export const demoGame = ({ betType, guess, betAmount, betMultiplier = 1 }) => {
  const d1 = (randU32() % 6) + 1;
  const d2 = (randU32() % 6) + 1;
  const bet = Math.max(1, Math.floor(betAmount));
  let roll = d1;
  let rollTwo = d2;
  let payout = 0;

  switch (betType) {
    case 0:
      if (d1 === guess) payout = bet * 5;
      break;
    case 1:
      if (d1 <= 3) payout = Math.floor(bet * 1.9);
      break;
    case 2:
      if (d1 >= 4) payout = Math.floor(bet * 1.9);
      break;
    case 3:
      roll = d1 + d2;
      rollTwo = d2;
      if (roll === guess) payout = Math.floor(bet * (SUM_MULTIPLIERS[guess] ?? 0));
      break;
    case 4: {
      roll = randU32() % 2;
      if (roll === guess) payout = bet * 2;
      break;
    }
    case 5: {
      const playerCard = (randU32() % 13) + 1;
      const houseCard = (randU32() % 13) + 1;
      roll = playerCard;
      rollTwo = houseCard;
      if (playerCard === houseCard) payout = bet;
      else if (
        (guess === 1 && playerCard > houseCard) ||
        (guess === 0 && playerCard < houseCard)
      )
        payout = bet * 2;
      break;
    }
    case 6: {
      const house = randU32() % 3;
      roll = guess;
      rollTwo = house;
      if (house === guess) payout = bet;
      else if ((guess + 2) % 3 === house) payout = Math.floor(bet * 2.9);
      break;
    }
    case 7: {
      const byte = randU32() & 0xff;
      let bits = 0;
      for (let value = byte; value; value >>= 1) bits += value & 1;
      roll = bits;
      payout = Math.floor(bet * PLINKO[roll]);
      break;
    }
    case 8:
      roll = randU32() % 12;
      payout = Math.floor(bet * WHEEL[roll]);
      break;
    case 9: {
      const u = randU32();
      const crashX100 = Math.min(
        100000,
        Math.max(100, Math.floor((97 * 2 ** 32) / (2 ** 32 - u))),
      );
      roll = guess;
      rollTwo = crashX100;
      if (crashX100 >= guess * 10) payout = Math.floor((bet * guess) / 10);
      break;
    }
    case 10: {
      let mask = 0;
      let placed = 0;
      let cursor = randU32() % 25;
      while (placed < 5) {
        if (!(mask & (1 << cursor))) {
          mask |= 1 << cursor;
          placed += 1;
        }
        cursor = (cursor + 1) % 25;
      }
      roll = mask;
      let hits = 0;
      for (let i = 0; i < 3; i += 1) {
        const tile = (guess >> (i * 5)) & 31;
        if (mask & (1 << tile)) hits += 1;
      }
      rollTwo = 3 - hits;
      if (hits === 0) payout = Math.floor(bet * 1.9);
      break;
    }
    case 11:
      roll = randU32() % 100;
      if (roll === guess) payout = bet * 90;
      break;
    default:
      break;
  }

  // Demo pays 5x on exact like the contract; betMultiplier kept for future.
  void betMultiplier;
  return {
    id: 900000 + (randU32() % 99999),
    betType,
    playerGuess: guess,
    betAmount: bet,
    status: "Settled",
    roll,
    rollTwo,
    payout,
    createdAt: Math.floor(Date.now() / 1000),
    demo: true,
  };
};
