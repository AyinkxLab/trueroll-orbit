export const MIN_BET_XLM = 0.1;
export const MAX_BET_XLM = 1000;
export const PAYOUT_MULTIPLIER = 5;
export const REFUND_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Game modes. betType matches the contract; payout is a multiple of the bet. */
export const MODES = {
  exact: { id: 0, label: "Exact", hint: "Guess the exact roll (1–6)" },
  low: { id: 1, label: "Low 1–3", hint: "Win if the die rolls 1, 2 or 3" },
  high: { id: 2, label: "High 4–6", hint: "Win if the die rolls 4, 5 or 6" },
  sum: { id: 3, label: "2 Dice Sum", hint: "Bet on the sum of two dice (2–12)" },
};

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

/** Payout multiple for a mode and optional guess (exact die or sum). */
export function payoutMultiplier(mode, guess) {
  if (mode === "low" || mode === "high") return 1.9;
  if (mode === "sum") return SUM_MULTIPLIERS[guess] ?? 0;
  return PAYOUT_MULTIPLIER;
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

/** Text announced by screen readers when a game changes state. */
export function describeGame(game) {
  if (!game) return "";

  if (game.status === "Settled") {
    const result =
      game.payout > 0 ? `You won ${game.payout / 10_000_000} XLM` : "You lost";
    const rollText =
      game.betType === 3
        ? `The dice rolled ${game.roll} and ${game.rollTwo ?? 0} (sum ${game.roll + (game.rollTwo ?? 0)})`
        : `The die rolled ${game.roll}`;
    return `Game ${game.id} settled. ${rollText}. ${result}.`;
  }
  if (game.status === "Refunded") {
    return `Game ${game.id} was refunded.`;
  }
  if (game.status === "WaitingForHouseReveal") {
    return `Game ${game.id} placed. Waiting for the house reveal.`;
  }

  return "";
}
