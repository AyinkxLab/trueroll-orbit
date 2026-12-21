import test from "node:test";
import assert from "node:assert/strict";
import { parseAgentConfig, findGameId } from "./lib.mjs";

const SECRET = "S" + "A".repeat(55);

test("parses defaults for a testnet secret", () => {
  const config = parseAgentConfig({ AGENT_SECRET: SECRET });
  assert.equal(config.network, "stellar:testnet");
  assert.equal(config.rounds, 1);
  assert.deepEqual(config.modes, ["exact"]);
  assert.equal(config.guessFor("exact"), 4);
  assert.equal(config.wagerStroops, 1_000_000);
  assert.match(config.apiUrl, /^https:\/\//);
});

test("normalizes API_URL and parses overrides", () => {
  const config = parseAgentConfig({
    AGENT_SECRET: SECRET,
    API_URL: "http://localhost:3001/",
    ROUNDS: "2",
    GUESS: "6",
    WAGER_STROOPS: "2000000",
  });
  assert.equal(config.apiUrl, "http://localhost:3001");
  assert.equal(config.rounds, 2);
  assert.equal(config.guessFor("exact"), 6);
  assert.equal(config.wagerStroops, 2_000_000);
});

test("parses a comma list of modes with per-mode default guesses", () => {
  const config = parseAgentConfig({
    AGENT_SECRET: SECRET,
    MODES: "exact,plinko,crash,mines,coin",
    ROUNDS: "5",
  });
  assert.deepEqual(config.modes, ["exact", "plinko", "crash", "mines", "coin"]);
  assert.equal(config.guessFor("exact"), 4);
  assert.equal(config.guessFor("plinko"), 0);
  assert.equal(config.guessFor("crash"), 20);
  assert.equal(config.guessFor("mines"), 2080);
  assert.equal(config.guessFor("coin"), 0);
});

test("rejects mainnet, bad secrets, bad guesses and bad wagers", () => {
  assert.throws(() => parseAgentConfig({ AGENT_SECRET: SECRET, X402_NETWORK: "stellar:pubnet" }), /testnet only/);
  assert.throws(() => parseAgentConfig({}), /Stellar secret key/);
  assert.throws(() => parseAgentConfig({ AGENT_SECRET: SECRET, GUESS: "-1" }), /GUESS/);
  assert.throws(() => parseAgentConfig({ AGENT_SECRET: SECRET, GUESS: "1.5" }), /GUESS/);
  assert.throws(() => parseAgentConfig({ AGENT_SECRET: SECRET, MODES: "exact,nope" }), /MODES/);
  assert.throws(() => parseAgentConfig({ AGENT_SECRET: SECRET, WAGER_STROOPS: "999" }), /WAGER_STROOPS/);
  assert.throws(() => parseAgentConfig({ AGENT_SECRET: SECRET, ROUNDS: "0" }), /ROUNDS/);
  assert.throws(() => parseAgentConfig({ AGENT_SECRET: SECRET, API_URL: "ftp://x" }), /API_URL/);
});

test("findGameId matches player and commit", () => {
  const games = [
    { id: 9, player: "GOTHER", playerCommit: "aa" },
    { id: 8, player: "GME", playerCommit: "bb" },
  ];
  assert.equal(findGameId(games, "GME", "bb"), 8);
  assert.equal(findGameId(games, "GME", "cc"), null);
  assert.equal(findGameId(null, "GME", "bb"), null);
});
