export const MIN_BET_XLM = 0.1;
export const MAX_BET_XLM = 1000;
export const PAYOUT_MULTIPLIER = 5;
export const REFUND_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Game modes. betType matches the contract; payout is a multiple of the bet. */
export const MODES = {
  exact: {
    id: 0,
    label: "Exact",
    hint: "Guess the exact roll (1–6)",
    group: "dice",
    how: "Pick one number. One die rolls — if it lands on your number you win 5× your bet.",
  },
  low: {
    id: 1,
    label: "Low 1–3",
    hint: "Win if the die rolls 1, 2 or 3",
    group: "dice",
    how: "No pick needed. One die rolls — 1, 2 or 3 wins and pays 1.9×; 4–6 loses.",
  },
  high: {
    id: 2,
    label: "High 4–6",
    hint: "Win if the die rolls 4, 5 or 6",
    group: "dice",
    how: "No pick needed. One die rolls — 4, 5 or 6 wins and pays 1.9×; 1–3 loses.",
  },
  sum: {
    id: 3,
    label: "2 Dice Sum",
    hint: "Bet on the sum of two dice (2–12)",
    group: "dice",
    how: "Pick a total from 2 to 12. Two dice roll — if their sum matches your pick you win the shown multiplier (5× for 7, up to 34× for 2 or 12).",
  },
  coin: {
    id: 4,
    label: "Coin Flip",
    hint: "Call the coin — double or nothing",
    group: "arcade",
    how: "Call Heads or Tails. A coin flips — match it and double your bet (2×), miss it and lose the stake.",
  },
  war: {
    id: 5,
    label: "Higher / Lower",
    hint: "Will your card beat the house card? Ties push",
    group: "arcade",
    how: "Pick Higher or Lower. You and the house each draw a card from 1 to 13. If your card wins you get 2×; a tie refunds your bet.",
  },
  rps: {
    id: 6,
    label: "Rock Paper Scissors",
    hint: "Pick your move — a win pays 2.9×, ties push",
    group: "arcade",
    how: "Choose Rock, Paper or Scissors. If your move beats the house you win 2.9×; a tie refunds your bet; a loss takes the stake.",
  },
  plinko: {
    id: 7,
    label: "Plinko",
    hint: "Drop a ball through 8 pegs — up to 13×",
    group: "arcade",
    how: "No pick needed. A ball drops through 8 pegs into one of 9 slots. The centre slots pay 13×, the outer slots pay less (down to 0.4×). The highlighted slot shows where it landed.",
  },
  wheel: {
    id: 8,
    label: "Lucky Wheel",
    hint: "Spin the 12-segment wheel — up to 3×",
    group: "arcade",
    how: "No pick needed. A 12-segment wheel spins once — the segment it stops on is your multiplier (0×, 1.2×, 1.5×, 2× or 3×).",
  },
  crash: {
    id: 9,
    label: "Crash",
    hint: "Pick a cash-out target; win if the rocket survives",
    group: "arcade",
    how: "Pick a cash-out target (1.5× to 10×). A rocket's crash point is fixed on-chain — if it reaches your target before crashing you win your target multiplier; crash earlier and you lose.",
  },
  mines: {
    id: 10,
    label: "Mines",
    hint: "Pick 3 safe tiles on the 5×5 board — pays 1.9×",
    group: "arcade",
    how: "Pick 3 tiles from the 5×5 board. Five mines are hidden — if all three of your tiles are safe you win 1.9×; hit any mine and the stake is gone.",
  },
  roulette: {
    id: 12,
    label: "Roulette",
    hint: "European roulette: straight numbers pay 36x, outside bets pay 2x",
    group: "arcade",
    how: "Pick one number 0-36 (pays 36x) or an outside bet: Red, Black, Even, Odd, 1-18 or 19-36 (pays 2x). One spin from 0 to 36 decides it; 0 loses outside bets.",
  },
  lotto: {
    id: 13,
    label: "Lucky 100",
    hint: "Pick 1-5 numbers 0-99; 5 drawn numbers pay by matches (up to 200x)",
    group: "arcade",
    how: "Choose between 1 and 5 different numbers from 0 to 99. Five numbers are drawn; each match pays more: 1 match 2x, 2 matches 5x, 3 matches 20x, 4 matches 80x, all 5 matches 200x the bet.",
  },
};

export const MODE_KEYS = Object.keys(MODES);
export const BET_TYPE_MODES = Object.fromEntries(
  Object.entries(MODES).map(([key, value]) => [value.id, key]),
);

export const SUM_MULTIPLIERS = {
  2: 34,
  3: 17,
  4: 11,
  5: 8,
  6: 6,
  7: 5,
  8: 6,
  9: 8,
  10: 11,
  11: 17,
  12: 34,
};

export const PLINKO_MULTIPLIERS = [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13];
export const WHEEL_MULTIPLIERS = [0, 1.5, 0, 2, 1.2, 0, 3, 0, 1.2, 0, 3, 0];
export const COIN_SIDES = ["Heads", "Tails"];
export const WAR_SIDES = ["Lower", "Higher"];
export const RPS_MOVES = ["Rock", "Paper", "Scissors"];
export const LUCKY_MULTIPLIERS = [0, 2, 5, 20, 80, 200];
export const ROULETTE_RED = [
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
];
export const ROULETTE_OUTSIDE = [
  { value: 37, label: "Red" },
  { value: 38, label: "Black" },
  { value: 39, label: "Even" },
  { value: 40, label: "Odd" },
  { value: 41, label: "1-18" },
  { value: 42, label: "19-36" },
];
export const CRASH_TARGETS = [
  { value: 15, multiplier: 1.5 },
  { value: 20, multiplier: 2 },
  { value: 30, multiplier: 3 },
  { value: 50, multiplier: 5 },
  { value: 100, multiplier: 10 },
];

/** Pack three tile indices (0–24) into the contract's u32 guess. */
export function packMinePicks(tiles) {
  return (tiles[0] ?? 0) | ((tiles[1] ?? 0) << 5) | ((tiles[2] ?? 0) << 10);
}

/** Payout multiple for a mode and optional guess. */
export function payoutMultiplier(mode, guess) {
  switch (mode) {
    case "low":
    case "high":
    case "mines":
      return 1.9;
    case "sum":
      return SUM_MULTIPLIERS[guess] ?? 0;
    case "coin":
    case "war":
      return 2;
    case "rps":
      return 2.9;
    case "plinko":
      return 13;
    case "wheel":
      return 3;
    case "crash":
      return Number(guess) > 0 ? Number(guess) / 10 : 0;
    case "lotto":
      return 200;
    case "roulette":
      return Number(guess) <= 36 ? 36 : 2;
    default:
      return PAYOUT_MULTIPLIER;
  }
}

/** Whether the top payout is only a cap (Plinko, Wheel, Lucky 100 multi-pick). */
export const isUpToMode = (mode) =>
  mode === "plinko" || mode === "wheel" || mode === "lotto";

/** Human-readable outcome for a settled game, shared by the screen reader and share card. */
export function describeOutcome(game) {
  if (!game) return "";
  const rollTwo = game.rollTwo ?? 0;
  switch (game.betType) {
    case 0:
      return `The die rolled ${game.roll}`;
    case 1:
      return `The die rolled ${game.roll} (Low 1–3)`;
    case 2:
      return `The die rolled ${game.roll} (High 4–6)`;
    case 3:
      return `The dice rolled ${game.roll} and ${rollTwo} (sum ${game.roll + rollTwo})`;
    case 4:
      return `The coin landed ${COIN_SIDES[game.roll] ?? "?"}`;
    case 5:
      return `Your card ${game.roll} vs house card ${rollTwo}`;
    case 6:
      return `You played ${RPS_MOVES[game.roll] ?? "?"}, house played ${RPS_MOVES[rollTwo] ?? "?"}`;
    case 7:
      return `The ball landed in bin ${game.roll} (${PLINKO_MULTIPLIERS[game.roll] ?? 0}×)`;
    case 8:
      return `The wheel stopped on segment ${game.roll} (${WHEEL_MULTIPLIERS[game.roll] ?? 0}×)`;
    case 9:
      return `Crash point was ${(rollTwo / 100).toFixed(2)}× (your target ${(game.playerGuess / 10).toFixed(1)}×)`;
    case 10: {
      const mask = game.roll;
      const mines = Array.from({ length: 25 }, (_, i) => i).filter(
        (i) => (mask >> i) & 1,
      );
      return `You hit ${rollTwo} of 3 picks; mines were at tiles ${mines.map((i) => i + 1).join(", ")}`;
    }
    case 11:
      return `The lucky number drawn was ${game.roll}`;
    case 12: {
      const red = ROULETTE_RED.includes(game.roll);
      return `Roulette spin landed on ${game.roll} ${game.roll === 0 ? "Green" : red ? "Red" : "Black"}`;
    }
    case 13: {
      const mine = game.roll;
      const picks = game.picks || [];
      const draws = game.draws || [];
      return `You picked ${picks.join(", ")}; drawn ${draws.join(", ")} — ${mine} match${mine === 1 ? "" : "es"}`;
    }
    default:
      return `The die rolled ${game.roll}`;
  }
}

/** Text announced by screen readers when a game changes state. */
export function describeGame(game, symbol = "XLM") {
  if (!game) return "";

  if (game.status === "Settled") {
    const result =
      game.payout > 0 ? `You won ${game.payout / 10_000_000} ${symbol}` : "You lost";
    return `Game ${game.id} settled. ${describeOutcome(game)}. ${result}.`;
  }
  if (game.status === "Refunded") {
    return `Game ${game.id} was refunded.`;
  }
  if (game.status === "WaitingForHouseReveal") {
    return `Game ${game.id} placed. Waiting for the house reveal.`;
  }

  return "";
}

/**
 * Validates a bet typed by the player.
 * Returns { ok: true } or { ok: false, error } with a message safe to show.
 */
export function validateBetAmount(value) {
  const amount = Number(value);

  if (!Number.isFinite(amount)) {
    return { ok: false, error: "Enter a bet amount." };
  }
  if (amount < MIN_BET_XLM || amount > MAX_BET_XLM) {
    return {
      ok: false,
      error: `Bets must be between ${MIN_BET_XLM} and ${MAX_BET_XLM.toLocaleString("en-US")} XLM.`,
    };
  }

  return { ok: true, amount };
}

/** Whether a game has passed the 24-hour refund window. */
export function refundStatus(game, now = Date.now()) {
  const createdAtMs = Number(game?.createdAt ?? 0) * 1000;
  const remainingMs = Math.max(0, createdAtMs + REFUND_WINDOW_MS - now);
  return { eligible: remainingMs === 0, remainingMs };
}

/** Short countdown such as "3h 12m". */
export function formatRefundWait(ms) {
  const minutes = Math.ceil(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}
