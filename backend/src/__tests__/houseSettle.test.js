const { shouldRotateCommitment, MAX_INDEX, LEGACY_EXHAUSTED_INDEX } = require("../houseSettle");

describe("shouldRotateCommitment", () => {
  test("rotates after a reveal so the public secret is never reused", () => {
    expect(shouldRotateCommitment({ revealed: 1, currentIndex: 5 })).toBe(true);
    expect(shouldRotateCommitment({ revealed: 3, currentIndex: MAX_INDEX - 1 })).toBe(true);
  });

  test("skips rotation on quiet runs to keep the index budget", () => {
    expect(shouldRotateCommitment({ revealed: 0, currentIndex: 5 })).toBe(false);
    expect(shouldRotateCommitment({ revealed: 0, currentIndex: MAX_INDEX })).toBe(false);
  });

  test("rotates once off the legacy index 400 even without a reveal", () => {
    expect(LEGACY_EXHAUSTED_INDEX).toBe(400);
    expect(shouldRotateCommitment({ revealed: 0, currentIndex: 400 })).toBe(true);
    expect(shouldRotateCommitment({ revealed: 0, currentIndex: 401 })).toBe(false);
  });

  test("throws when a needed rotation would exceed MAX_INDEX", () => {
    expect(() => shouldRotateCommitment({ revealed: 1, currentIndex: MAX_INDEX })).toThrow(
      /index exhausted/,
    );
    expect(() => shouldRotateCommitment({ revealed: 0, currentIndex: 400, maxIndex: 400 })).toThrow(
      /index exhausted/,
    );
  });
});
