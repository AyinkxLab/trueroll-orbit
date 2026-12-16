import { describe, expect, it } from "vitest";
import { deriveDice, sha256Hex, verifyGame } from "./fairness";

const hex = (fill) => fill.repeat(64).slice(0, 64);

describe("fairness verifier", () => {
  it("derives dice from xor of the two secrets", () => {
    const dice = deriveDice(hex("00"), hex("00"));
    expect(dice).toEqual({ die1: 1, die2: 1 });
  });

  it("matches the contract sha256 commit for a known vector", async () => {
    const commit = await sha256Hex(
      "0000000000000000000000000000000000000000000000000000000000000000",
    );
    expect(commit).toBe(
      "66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925",
    );
  });

  it("flags a mismatched secret and accepts a consistent game", async () => {
    const playerSecret = hex("01");
    const houseSecret = hex("02");
    const { die1, die2 } = deriveDice(playerSecret, houseSecret);
    const game = {
      betType: 3,
      roll: die1,
      rollTwo: die2,
      playerCommit: await sha256Hex(playerSecret),
      houseCommit: await sha256Hex(houseSecret),
    };
    const ok = await verifyGame({ game, playerSecret, houseSecret });
    expect(ok.ok).toBe(true);
    const bad = await verifyGame({
      game,
      playerSecret: hex("03"),
      houseSecret,
    });
    expect(bad.ok).toBe(false);
    expect(bad.issues.length).toBeGreaterThan(0);
  });

  it("rejects malformed secret input", async () => {
    await expect(sha256Hex("xyz")).rejects.toThrow(/64 hex/i);
  });
});
