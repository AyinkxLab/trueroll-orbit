import { describe, expect, it } from "vitest";
import {
  MAX_BET_XLM,
  MIN_BET_XLM,
  REFUND_WINDOW_MS,
  describeGame,
  formatRefundWait,
  refundStatus,
  validateBetAmount,
} from "./bet";

describe("validateBetAmount", () => {
  it("accepts bets inside the range", () => {
    expect(validateBetAmount(MIN_BET_XLM)).toEqual({
      ok: true,
      amount: MIN_BET_XLM,
    });
    expect(validateBetAmount(25)).toEqual({ ok: true, amount: 25 });
    expect(validateBetAmount(MAX_BET_XLM).ok).toBe(true);
  });

  it("rejects bets outside the range", () => {
    const low = validateBetAmount(0.05);
    const high = validateBetAmount(MAX_BET_XLM + 1);

    expect(low.ok).toBe(false);
    expect(low.error).toMatch(/between 0.1 and 1,000 XLM/);
    expect(high.ok).toBe(false);
    expect(high.error).toMatch(/between 0.1 and 1,000 XLM/);
  });

  it("rejects values that are not numbers", () => {
    expect(validateBetAmount("").ok).toBe(false);
    expect(validateBetAmount("abc").ok).toBe(false);
  });
});

describe("describeGame", () => {
  it("announces a win with the roll and the payout", () => {
    const text = describeGame({ id: 7, status: "Settled", roll: 4, payout: 125000000 });

    expect(text).toBe("Game 7 settled. The die rolled 4. You won 12.5 XLM.");
  });

  it("announces the payout in the table's token", () => {
    const text = describeGame(
      { id: 7, status: "Settled", roll: 4, payout: 125000000 },
      "USDC",
    );

    expect(text).toBe("Game 7 settled. The die rolled 4. You won 12.5 USDC.");
  });

  it("announces a loss", () => {
    expect(describeGame({ id: 8, status: "Settled", roll: 2, payout: 0 })).toBe(
      "Game 8 settled. The die rolled 2. You lost.",
    );
  });

  it("announces a refund and a pending reveal", () => {
    expect(describeGame({ id: 9, status: "Refunded" })).toBe("Game 9 was refunded.");
    expect(describeGame({ id: 10, status: "WaitingForHouseReveal" })).toBe(
      "Game 10 placed. Waiting for the house reveal.",
    );
  });

  it("stays quiet when there is no game", () => {
    expect(describeGame(null)).toBe("");
  });
});

describe("refundStatus", () => {
  const createdAt = 1_700_000_000;
  const eligibleAt = createdAt * 1000 + REFUND_WINDOW_MS;

  it("stays ineligible just under 24 hours", () => {
    expect(refundStatus({ createdAt }, eligibleAt - 1_000)).toEqual({
      eligible: false,
      remainingMs: 1_000,
    });
  });

  it("becomes eligible at and just over 24 hours", () => {
    expect(refundStatus({ createdAt }, eligibleAt)).toEqual({
      eligible: true,
      remainingMs: 0,
    });
    expect(refundStatus({ createdAt }, eligibleAt + 1_000)).toEqual({
      eligible: true,
      remainingMs: 0,
    });
  });

  it("formats the remaining wait", () => {
    expect(formatRefundWait(3 * 60 * 60 * 1000 + 12 * 60 * 1000)).toBe("3h 12m");
    expect(formatRefundWait(45 * 60 * 1000)).toBe("45m");
  });
});

import { payoutMultiplier, SUM_MULTIPLIERS } from "./bet";
describe("payoutMultiplier", () => {
  it("pays 5x exact, 1.9x low/high and the sum table", () => {
    expect(payoutMultiplier("exact", 4)).toBe(5);
    expect(payoutMultiplier("low")).toBe(1.9);
    expect(payoutMultiplier("high")).toBe(1.9);
    expect(payoutMultiplier("sum", 7)).toBe(5);
    expect(payoutMultiplier("sum", 2)).toBe(SUM_MULTIPLIERS[2]);
    expect(payoutMultiplier("sum", 12)).toBe(34);
  });
});

import { packMinePicks, describeOutcome, PLINKO_MULTIPLIERS } from "./bet";
describe("arcade modes", () => {
  it("computes payouts for every arcade mode", () => {
    expect(payoutMultiplier("coin")).toBe(2);
    expect(payoutMultiplier("war")).toBe(2);
    expect(payoutMultiplier("rps")).toBe(2.9);
    expect(payoutMultiplier("plinko")).toBe(13);
    expect(payoutMultiplier("wheel")).toBe(3);
    expect(payoutMultiplier("crash", 25)).toBe(2.5);
    expect(payoutMultiplier("mines")).toBe(1.9);
    expect(payoutMultiplier("lotto")).toBe(200);
    expect(payoutMultiplier("roulette", 17)).toBe(36);
    expect(payoutMultiplier("roulette", 37)).toBe(2);
  });

  it("packs three mine tiles into a single u32", () => {
    expect(packMinePicks([0, 0, 0])).toBe(0);
    expect(packMinePicks([1, 2, 3])).toBe(1 | (2 << 5) | (3 << 10));
    expect(packMinePicks([24, 12, 7])).toBe(24 | (12 << 5) | (7 << 10));
  });

  it("describes arcade outcomes", () => {
    expect(describeOutcome({ betType: 4, roll: 1, rollTwo: 0 })).toMatch(/Tails/);
    expect(describeOutcome({ betType: 7, roll: 0, rollTwo: 0 })).toMatch(
      `${PLINKO_MULTIPLIERS[0]}×`,
    );
    expect(
      describeOutcome({ betType: 9, roll: 20, rollTwo: 250, playerGuess: 20 }),
    ).toMatch(/2\.50×/);
    expect(
      describeOutcome({ betType: 10, roll: 1 << 5, rollTwo: 2, playerGuess: 0 }),
    ).toMatch(/mine/i);
  });
});
