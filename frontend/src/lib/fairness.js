const hexToBytes = (hex) => {
  const clean = String(hex || "")
    .trim()
    .replace(/^0x/i, "");
  if (clean.length !== 64 || !/^[0-9a-f]+$/i.test(clean)) {
    throw new Error("Secrets must be 64 hex characters (32 bytes).");
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
};

export const sha256Hex = async (hex) => {
  const bytes = hexToBytes(hex);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
};

const u32 = (bytes, offset) =>
  ((bytes[offset] << 24) |
    (bytes[offset + 1] << 16) |
    (bytes[offset + 2] << 8) |
    bytes[offset + 3]) >>>
  0;

// Matches contract combine_dice: xor the two 32-byte secrets, then take the
// first two big-endian 32-bit words mod 6 + 1.
export const deriveDice = (playerSecretHex, houseSecretHex) => {
  const a = hexToBytes(playerSecretHex);
  const b = hexToBytes(houseSecretHex);
  const xor = a.map((byte, index) => byte ^ b[index]);
  return { die1: (u32(xor, 0) % 6) + 1, die2: (u32(xor, 4) % 6) + 1 };
};

export const verifyGame = async ({ game, playerSecret, houseSecret }) => {
  const issues = [];
  const playerCommit = await sha256Hex(playerSecret);
  const houseCommit = await sha256Hex(houseSecret);
  if (String(game.playerCommit).toLowerCase() !== playerCommit) {
    issues.push("Player secret does not match the on-chain player commit.");
  }
  if (String(game.houseCommit).toLowerCase() !== houseCommit) {
    issues.push("House secret does not match the on-chain house commit.");
  }
  const { die1, die2 } = deriveDice(playerSecret, houseSecret);
  if (game.roll !== die1) {
    issues.push(`Derived die 1 is ${die1}, contract recorded ${game.roll}.`);
  }
  if (
    (game.betType === 3 || game.betType === 0) &&
    game.rollTwo &&
    game.rollTwo !== die2
  ) {
    issues.push(`Derived die 2 is ${die2}, contract recorded ${game.rollTwo}.`);
  }
  return { ok: issues.length === 0, issues, die1, die2, playerCommit, houseCommit };
};
