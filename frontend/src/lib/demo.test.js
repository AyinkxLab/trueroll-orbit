import { describe, expect, it } from "vitest";
import { demoGame } from "./demo";

describe("demoGame", () => {
  it("returns a settled game with valid ranges for every mode", () => {
    const cases = [
      [0, 3],
      [1, 0],
      [2, 0],
      [3, 7],
      [4, 1],
      [5, 1],
      [6, 2],
      [7, 0],
      [8, 0],
      [9, 20],
      [10, 0 | (1 << 5) | (2 << 10)],
      [11, 42],
    ];
    for (const [betType, guess] of cases) {
      const game = demoGame({ betType, guess, betAmount: 250_000_000 });
      expect(game.status).toBe("Settled");
      expect(game.betType).toBe(betType);
      expect(Number.isInteger(game.payout)).toBe(true);
      expect(game.payout).toBeGreaterThanOrEqual(0);
      if (betType === 11) {
        expect(game.roll).toBeGreaterThanOrEqual(0);
        expect(game.roll).toBeLessThan(100);
        expect(game.payout === 250_000_000 * 90 || game.payout === 0).toBe(true);
      }
      if (betType === 0) {
        expect(game.roll).toBeGreaterThanOrEqual(1);
        expect(game.roll).toBeLessThanOrEqual(6);
        expect(game.payout === 1_250_000_000 || game.payout === 0).toBe(true);
      }
    }
  });

  it("never pays more than the table maximum for plinko", () => {
    for (let i = 0; i < 200; i += 1) {
      const game = demoGame({ betType: 7, guess: 0, betAmount: 10_000_000 });
      expect(game.payout).toBeLessThanOrEqual(130_000_000);
    }
  });
});
