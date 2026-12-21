import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { COIN_SIDES, PLINKO_MULTIPLIERS, RPS_MOVES, WHEEL_MULTIPLIERS } from "../lib/bet";

const EASE_OUT = [0.16, 1, 0.3, 1];

const CARD_LABELS = [
  "",
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
];
const RPS_ICONS = ["✊", "✋", "✌️"];
const WHEEL_COLORS = [
  "#1b2a1d",
  "#8ee25a",
  "#1b2a1d",
  "#c8ff7d",
  "#2f6b3a",
  "#1b2a1d",
  "#f6d365",
  "#1b2a1d",
  "#2f6b3a",
  "#1b2a1d",
  "#f6d365",
  "#1b2a1d",
];

const ArcadeStatus = ({ children }) => (
  <p className="arcade-status" role="status">
    {children}
  </p>
);

/* ── Coin Flip ─────────────────────────────────────────────────────── */
const CoinView = ({ rolling, result }) => {
  const landed = result ? COIN_SIDES[result.roll] : null;
  const tails = landed === "Tails";
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="coin-arena">
        <motion.div
          className="coin-lift"
          animate={rolling ? { y: [0, -66, 0] } : result ? { y: 0 } : { y: [0, -6, 0] }}
          transition={
            rolling
              ? { duration: 0.95, repeat: Infinity, ease: "easeInOut" }
              : result
                ? { duration: 0.3 }
                : { duration: 3.4, repeat: Infinity, ease: "easeInOut" }
          }
        >
          <motion.div
            className="coin-3d"
            animate={
              rolling
                ? { rotateX: [0, 360, 720] }
                : result
                  ? { rotateX: tails ? 900 : 720 }
                  : { rotateX: [0, 12, 0, -12, 0], rotateY: [0, 9, 0, -9, 0] }
            }
            transition={
              rolling
                ? { duration: 0.72, repeat: Infinity, ease: "linear" }
                : result
                  ? { duration: 1.05, ease: EASE_OUT }
                  : { duration: 4.5, repeat: Infinity, ease: "easeInOut" }
            }
          >
            <span className="coin-disc coin-front">
              <span className="coin-mark">H</span>
              <span className="coin-stars">★ ★ ★</span>
            </span>
            <span className="coin-disc coin-back">
              <span className="coin-mark">T</span>
              <span className="coin-stars">★ ★ ★</span>
            </span>
          </motion.div>
        </motion.div>
        <motion.div
          className="coin-ground-shadow"
          animate={
            rolling
              ? { scaleX: [1, 0.5, 1], opacity: [0.75, 0.22, 0.75] }
              : { scaleX: 1, opacity: 0.6 }
          }
          transition={
            rolling
              ? { duration: 0.95, repeat: Infinity, ease: "easeInOut" }
              : { duration: 0.4 }
          }
        />
      </div>
      {result ? (
        <motion.span
          key={`${result.id}-${landed}`}
          initial={{ opacity: 0, y: 8, scale: 0.8 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ delay: 0.9, type: "spring", bounce: 0.45 }}
          className={`arcade-pill ${tails ? "arcade-pill-silver" : "arcade-pill-gold"}`}
        >
          {landed}
        </motion.span>
      ) : (
        <span className="arcade-pill arcade-pill-ghost">
          {rolling ? "Flipping…" : "Heads or Tails"}
        </span>
      )}
      <ArcadeStatus>
        {rolling
          ? "Coin is in the air…"
          : result
            ? `Landed on ${landed}`
            : "Call it — Heads or Tails"}
      </ArcadeStatus>
    </div>
  );
};

/* ── Higher / Lower (War) ──────────────────────────────────────────── */
const PlayingCard = ({ value, label, highlight, delay = 0, rolling }) => (
  <div className="flex flex-col items-center gap-2">
    <span className="arcade-caption">{label}</span>
    <div className="card-scene">
      <motion.div
        className="card-float"
        animate={
          rolling ? { y: [0, -9, 0], rotate: [-2.5, 2.5, -2.5] } : { y: 0, rotate: 0 }
        }
        transition={
          rolling
            ? { duration: 0.62, repeat: Infinity, ease: "easeInOut", delay }
            : { duration: 0.25 }
        }
      >
        <motion.div
          key={rolling ? "back" : `face-${value ?? 0}`}
          initial={{ rotateY: 180, y: -34, opacity: 0 }}
          animate={{ rotateY: 0, y: 0, opacity: 1 }}
          transition={
            rolling
              ? { duration: 0.45, type: "spring", bounce: 0.3 }
              : { duration: 0.55, delay, type: "spring", bounce: 0.3 }
          }
          className={`playing-card ${highlight ? "playing-card-win" : ""} ${rolling ? "playing-card-back" : ""}`}
        >
          {rolling ? (
            <span className="playing-card-back-mark">♠</span>
          ) : (
            <>
              <span className="card-corner card-corner-tl">
                {value ? CARD_LABELS[value] : "–"}
              </span>
              <span className="card-corner card-corner-br">
                {value ? CARD_LABELS[value] : "–"}
              </span>
              <span className="card-rank">{value ? CARD_LABELS[value] : "–"}</span>
              <span className="card-suit">♠</span>
            </>
          )}
        </motion.div>
      </motion.div>
    </div>
  </div>
);

const WarView = ({ rolling, result }) => (
  <div className="flex flex-col items-center gap-3">
    <div className="flex items-center gap-6 sm:gap-10">
      <PlayingCard
        value={result?.roll}
        label="You"
        highlight={result?.won && result.roll !== result.rollTwo}
        delay={0.05}
        rolling={rolling}
      />
      <div className="war-vs">
        <span className="text-[10px] font-black tracking-widest text-muted">VS</span>
        <span className="text-xl">⚔️</span>
      </div>
      <PlayingCard value={result?.rollTwo} label="House" delay={0.24} rolling={rolling} />
    </div>
    <ArcadeStatus>
      {rolling
        ? "Dealing cards…"
        : result
          ? result.roll === result.rollTwo
            ? "Push — tie returns your bet"
            : result.won
              ? "Your card wins"
              : "House card wins"
          : "Higher or Lower — ties push"}
    </ArcadeStatus>
  </div>
);

/* ── Rock Paper Scissors ───────────────────────────────────────────── */
const RpsHand = ({ icon, label, rolling, delay = 0, winner, loser }) => {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!rolling) return undefined;
    const id = setInterval(() => setFrame((f) => (f + 1) % 3), 130 + delay * 200);
    return () => clearInterval(id);
  }, [rolling, delay]);
  const shown = rolling ? RPS_ICONS[frame] : icon;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className={`rps-pad ${winner ? "is-winner" : ""} ${loser ? "is-loser" : ""}`}>
        <motion.span
          key={rolling ? `rps-roll-${label}` : `${label}-${icon}`}
          animate={
            rolling
              ? { y: [0, -16, 0], rotate: [-10, 10, -10], scale: [1, 1.06, 1] }
              : { y: 0, rotate: 0, scale: [0.55, 1.18, 1] }
          }
          transition={
            rolling
              ? { duration: 0.42, repeat: Infinity, ease: "easeInOut", delay }
              : { duration: 0.42, type: "spring", bounce: 0.5 }
          }
          className="rps-hand"
        >
          {shown}
        </motion.span>
      </div>
      <span className="arcade-caption">{label}</span>
    </div>
  );
};

const RpsView = ({ rolling, result }) => {
  const tied = result ? result.roll === result.rollTwo : false;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-6 sm:gap-10">
        <RpsHand
          icon={result ? RPS_ICONS[result.roll] : "✊"}
          label={result ? `You · ${RPS_MOVES[result.roll]}` : "You"}
          rolling={rolling}
          winner={Boolean(result) && !tied && result.won}
          loser={Boolean(result) && !tied && !result.won}
        />
        <span className="text-[10px] font-black tracking-widest text-muted">VS</span>
        <RpsHand
          icon={result ? RPS_ICONS[result.rollTwo] : "✊"}
          label={result ? `House · ${RPS_MOVES[result.rollTwo]}` : "House"}
          rolling={rolling}
          delay={0.12}
          winner={Boolean(result) && !tied && !result.won}
          loser={Boolean(result) && !tied && result.won}
        />
      </div>
      <ArcadeStatus>
        {rolling
          ? "Rock… paper… scissors… shoot!"
          : result
            ? tied
              ? "Push — tie returns your bet"
              : result.won
                ? "You win this hand"
                : "House takes this hand"
            : "Rock, paper, scissors — ties push"}
      </ArcadeStatus>
    </div>
  );
};

/* ── Plinko ────────────────────────────────────────────────────────── */
const PLINKO_ROWS = 8;

/** Spread `rights` right-steps evenly across the 8 rows for a smooth zigzag. */
const plinkoPath = (bin) => {
  const rights = Math.max(0, Math.min(PLINKO_ROWS, bin ?? 4));
  const xs = [50];
  const ys = [4];
  let taken = 0;
  for (let step = 1; step <= PLINKO_ROWS; step += 1) {
    const before = Math.floor(((step - 1) * rights) / PLINKO_ROWS);
    const after = Math.floor((step * rights) / PLINKO_ROWS);
    taken += after - before;
    xs.push(50 + (2 * taken - step) * 5.6);
    ys.push(8 + step * 10.6);
  }
  return { xs, ys };
};

const PlinkoBoard = ({ rolling, result }) => {
  const bin = result?.roll;
  const landedPath = result ? plinkoPath(bin) : null;
  const idlePath = rolling ? plinkoPath(4) : null;
  return (
    <div className="w-full max-w-2xl flex flex-col items-center">
      <div className="relative w-full h-56">
        {/* peg pyramid */}
        <div className="absolute inset-0 flex flex-col items-center justify-start gap-3.5 pt-3">
          {Array.from({ length: PLINKO_ROWS }, (_, row) => (
            <div key={row} className="flex gap-4 sm:gap-6">
              {Array.from({ length: row + 3 }, (_, col) => (
                <span
                  key={col}
                  className={`w-1.5 h-1.5 rounded-full ${
                    rolling || result ? "plinko-peg-pulse" : "bg-white/25"
                  }`}
                  style={{ animationDelay: `${(row + col) * 45}ms` }}
                />
              ))}
            </div>
          ))}
        </div>
        {idlePath && (
          <motion.div
            key="ball-rolling"
            initial={{ left: "50%", top: "4%" }}
            animate={{
              left: idlePath.xs.map((x) => `${x}%`),
              top: idlePath.ys.map((y) => `${y}%`),
            }}
            transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut" }}
            className="plinko-ball"
          />
        )}
        {landedPath && (
          <motion.div
            key={`ball-${result.id}-${bin}`}
            initial={{ left: "50%", top: "4%", scale: 0.85 }}
            animate={{
              left: landedPath.xs.map((x) => `${x}%`),
              top: landedPath.ys.map((y) => `${y}%`),
              scale: 1,
            }}
            transition={{ duration: 1.45, ease: "easeInOut" }}
            className="plinko-ball"
          />
        )}
        {!rolling && !result && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-2xl opacity-25">🟡</span>
          </div>
        )}
      </div>
      <div className="grid grid-cols-9 gap-1.5 w-full">
        {PLINKO_MULTIPLIERS.map((mult, index) => {
          const active = Boolean(result) && bin === index;
          const dim = Boolean(result) && bin !== index;
          return (
            <motion.div
              key={index}
              animate={
                active ? { scale: [1, 1.22, 1.04], y: [0, -5, 0] } : { scale: 1, y: 0 }
              }
              transition={{ duration: 0.45, delay: active ? 1.35 : 0 }}
              className={`plinko-bin ${active ? "is-active" : ""} ${dim ? "is-dim" : ""}`}
            >
              {mult}×
            </motion.div>
          );
        })}
      </div>
      <ArcadeStatus>
        {rolling
          ? "Ball is bouncing through the pegs…"
          : result
            ? `Landed in slot ${bin} · ${PLINKO_MULTIPLIERS[bin]}×`
            : "Drop the ball — 9 slots"}
      </ArcadeStatus>
    </div>
  );
};

/* ── Lucky Wheel ───────────────────────────────────────────────────── */
const WHEEL_GRADIENT = `conic-gradient(${WHEEL_COLORS.map(
  (color, index) => `${color} ${index * 30}deg ${(index + 1) * 30}deg`,
).join(", ")})`;

const WheelView = ({ rolling, result }) => {
  const segment = result?.roll;
  // Pointer sits at the top; spin several turns then land the winning segment there.
  const targetRotation = segment !== undefined ? 360 * 6 - (segment * 30 + 15) : 0;
  return (
    <div className="flex flex-col items-center gap-3">
      <div className={`wheel-scene ${result ? "is-landed" : ""}`}>
        <div className={`wheel-pointer ${rolling ? "is-spinning" : ""}`}>▼</div>
        <motion.div
          className="wheel-disc"
          style={{ background: WHEEL_GRADIENT }}
          animate={
            rolling ? { rotate: [0, 360] } : { rotate: result ? targetRotation : 0 }
          }
          transition={
            rolling
              ? { duration: 0.85, repeat: Infinity, ease: "linear" }
              : { duration: 2.4, ease: EASE_OUT }
          }
        >
          {WHEEL_MULTIPLIERS.map((mult, index) => (
            <span
              key={index}
              className="wheel-label"
              style={{ transform: `rotate(${index * 30 + 15}deg) translateY(-94px)` }}
            >
              {mult}×
            </span>
          ))}
        </motion.div>
        <div className="wheel-hub">🎯</div>
      </div>
      {result ? (
        <motion.div
          key={`wheel-${result.id}-${segment}`}
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 2.1, type: "spring", bounce: 0.45 }}
          className="flex items-baseline gap-2"
        >
          <span className="text-3xl font-black tracking-tighter">
            {WHEEL_MULTIPLIERS[segment]}×
          </span>
        </motion.div>
      ) : (
        <div className="text-2xl font-black tracking-tighter text-white/70">
          {rolling ? (WHEEL_MULTIPLIERS[segment ?? 0] ?? "") : "12 segments"}
        </div>
      )}
      <ArcadeStatus>
        {rolling
          ? "The wheel is spinning…"
          : result
            ? `Stopped on segment ${segment} · ${WHEEL_MULTIPLIERS[segment]}×`
            : "Spin the 12-segment wheel — up to 3×"}
      </ArcadeStatus>
    </div>
  );
};

/* ── Crash ─────────────────────────────────────────────────────────── */
const CRASH_CURVE = "M 18 152 C 96 148, 168 118, 222 74 S 286 24, 312 14";

const CrashView = ({ rolling, result }) => {
  const crash = result ? result.rollTwo / 100 : null;
  const target = result ? result.playerGuess / 10 : null;
  const won = Boolean(result?.won);
  const [tick, setTick] = useState(1);
  useEffect(() => {
    if (!rolling) return undefined;
    let value = 1;
    const id = setInterval(() => {
      value = value < 12 ? value + 0.11 + value * 0.055 : 1;
      setTick(value);
    }, 90);
    return () => clearInterval(id);
  }, [rolling]);
  const crashLength = result
    ? Math.max(0.15, Math.min(0.94, (crash / Math.max(target, 1)) * 0.82))
    : 0;
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="crash-stage">
        <svg className="crash-graph" viewBox="0 0 320 170" aria-hidden="true">
          <path
            className="crash-grid-lines"
            d="M0 42 H320 M0 86 H320 M0 130 H320 M80 0 V170 M160 0 V170 M240 0 V170"
          />
          {rolling && (
            <motion.path
              d={CRASH_CURVE}
              fill="none"
              stroke="#b8f26d"
              strokeWidth="4"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.7, repeat: Infinity, ease: "easeOut" }}
            />
          )}
          {result && (
            <motion.path
              d={CRASH_CURVE}
              fill="none"
              stroke={won ? "#b8f26d" : "#f59e0b"}
              strokeWidth="4"
              strokeLinecap="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: won ? 1 : crashLength }}
              transition={{ duration: won ? 1.4 : 0.9, ease: "easeOut" }}
            />
          )}
          {!rolling && !result && (
            <path
              d={CRASH_CURVE}
              fill="none"
              stroke="rgba(255,255,255,0.07)"
              strokeWidth="4"
            />
          )}
        </svg>
        {rolling ? (
          <>
            <motion.div
              className="absolute left-3 bottom-6 text-4xl"
              animate={{
                x: [0, 70, 150, 242],
                y: [0, -10, -34, -86],
                rotate: [10, 22, 30, 36],
              }}
              transition={{ duration: 1.7, repeat: Infinity, ease: "easeOut" }}
            >
              🚀
            </motion.div>
            <span className="crash-readout">{tick.toFixed(2)}×</span>
          </>
        ) : result ? (
          <>
            <motion.div
              key={`crash-${result.id}`}
              className="absolute text-4xl"
              style={{ left: won ? "78%" : "42%", top: won ? "2%" : "38%" }}
              initial={{ scale: 0.5, opacity: 0, x: -40, y: 40 }}
              animate={
                won
                  ? { scale: 1, opacity: 1, x: 0, y: 0, rotate: 30 }
                  : {
                      scale: [1.25, 0.9, 1],
                      opacity: 1,
                      x: 0,
                      y: 0,
                      rotate: [0, -12, 8, 0],
                    }
              }
              transition={
                won
                  ? { duration: 0.7, delay: 0.9, type: "spring", bounce: 0.4 }
                  : { duration: 0.6, delay: 0.55 }
              }
            >
              {won ? "🚀" : "💥"}
            </motion.div>
            <motion.span
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: won ? 0.9 : 0.5, type: "spring", bounce: 0.45 }}
              className={`crash-readout ${won ? "is-win" : "is-crash"}`}
            >
              {crash.toFixed(2)}×
            </motion.span>
          </>
        ) : (
          <span className="crash-readout opacity-40">1.00×</span>
        )}
      </div>
      <ArcadeStatus>
        {rolling
          ? "Rocket is climbing…"
          : result
            ? `${won ? "Cashed out at" : "Crashed at"} ${crash.toFixed(2)}× · your target ${target.toFixed(1)}×`
            : "Pick a cash-out target — 1.5× to 10×"}
      </ArcadeStatus>
    </div>
  );
};

/* ── Mines ─────────────────────────────────────────────────────────── */
const MinesView = ({ rolling, result }) => {
  const mask = result?.roll ?? 0;
  const picks = result
    ? [
        result.playerGuess & 31,
        (result.playerGuess >> 5) & 31,
        (result.playerGuess >> 10) & 31,
      ]
    : [];
  return (
    <div className="w-full max-w-sm flex flex-col items-center gap-3">
      <div className="grid grid-cols-5 gap-2 w-full">
        {Array.from({ length: 25 }, (_, tile) => {
          const isMine = result ? (mask >> tile) & 1 : 0;
          const isPick = picks.includes(tile);
          const revealed = Boolean(result);
          const delay = revealed
            ? isPick || isMine
              ? (tile % 5) * 45
              : 140 + (tile % 7) * 28
            : 0;
          return (
            <div
              key={tile}
              className={`mine-tile ${revealed ? "is-open" : ""} ${rolling ? "is-scanning" : ""} ${
                revealed && isPick ? "is-pick" : ""
              } ${revealed && isMine ? "is-mine" : ""}`}
              style={{ "--d": tile, transitionDelay: `${delay}ms` }}
            >
              <div className="mine-tile-inner" style={{ transitionDelay: `${delay}ms` }}>
                <span className="mine-face mine-front">{rolling ? "?" : tile + 1}</span>
                <span className="mine-face mine-back">
                  {revealed ? (isMine ? "💣" : isPick ? "💎" : "") : "?"}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      <ArcadeStatus>
        {rolling
          ? "Sweeping the minefield…"
          : result
            ? `${result.rollTwo}/3 picks were safe`
            : "Pick 3 safe tiles — five mines are hidden"}
      </ArcadeStatus>
    </div>
  );
};

/* ── Roulette ──────────────────────────────────────────────────────── */
const RED_NUMBERS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
const POCKET = 360 / 37;
const rouletteColor = (n) =>
  n === 0 ? "#0f8a4c" : RED_NUMBERS.includes(n) ? "#c81e2b" : "#15171a";
const ROULETTE_GRADIENT = `conic-gradient(from ${-POCKET / 2}deg, ${Array.from(
  { length: 37 },
  (_, n) => `${rouletteColor(n)} ${n * POCKET}deg ${(n + 1) * POCKET}deg`,
).join(", ")})`;

const RouletteView = ({ rolling, result }) => {
  const spin = result?.roll;
  const target = spin !== undefined ? 360 * 6 - spin * POCKET : 0;
  const tone =
    spin === undefined
      ? ""
      : spin === 0
        ? "green"
        : RED_NUMBERS.includes(spin)
          ? "red"
          : "black";
  return (
    <div className="flex flex-col items-center gap-3">
      <div className={`roulette-scene ${result ? "is-landed" : ""}`}>
        <div className="roulette-pointer">▼</div>
        <motion.div
          className="roulette-wheel"
          style={{ background: ROULETTE_GRADIENT }}
          animate={rolling ? { rotate: [0, 360] } : { rotate: result ? target : 0 }}
          transition={
            rolling
              ? { duration: 0.7, repeat: Infinity, ease: "linear" }
              : { duration: 2.6, ease: EASE_OUT }
          }
        >
          {Array.from({ length: 37 }, (_, n) => (
            <span
              key={n}
              className="roulette-number"
              style={{
                transform: `rotate(${n * POCKET}deg) translateY(-99px) rotate(${-n * POCKET}deg)`,
              }}
            >
              {n}
            </span>
          ))}
        </motion.div>
        <div className="roulette-hub">🎰</div>
        {rolling && (
          <motion.div
            className="roulette-ball-orbit"
            animate={{ rotate: [0, -360] }}
            transition={{ duration: 0.62, repeat: Infinity, ease: "linear" }}
          >
            <span className="roulette-ball" />
          </motion.div>
        )}
        {result && (
          <motion.div
            className="roulette-ball-orbit"
            initial={{ rotate: -720 }}
            animate={{ rotate: 0 }}
            transition={{ duration: 1.5, ease: EASE_OUT }}
          >
            <span className="roulette-ball" />
          </motion.div>
        )}
      </div>
      {result ? (
        <motion.div
          key={`roulette-${result.id}-${spin}`}
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ delay: 2.3, type: "spring", bounce: 0.45 }}
          className="flex items-center gap-2"
        >
          <span className={`roulette-chip is-${tone}`}>{spin}</span>
          <span className="text-[10px] font-black uppercase tracking-widest text-muted">
            {spin === 0 ? "Zero" : RED_NUMBERS.includes(spin) ? "Red" : "Black"}
          </span>
        </motion.div>
      ) : null}
      <ArcadeStatus>
        {rolling
          ? "Spinning the wheel…"
          : result
            ? `Roulette · ${spin}`
            : "Place your bet to spin"}
      </ArcadeStatus>
    </div>
  );
};

/* ── Lucky 100 multi-pick ──────────────────────────────────────────── */
const LuckyView = ({ rolling, result }) => {
  const draws = result?.draws ?? [];
  const picks = result?.picks ?? [];
  return (
    <div className="flex flex-col items-center gap-4">
      {rolling ? (
        <div className="lotto-drum">
          {[7, 23, 42, 68, 91, 15, 54].map((num, index) => (
            <span
              key={num}
              className="lotto-ball"
              style={{
                left: `${16 + ((index * 29) % 64)}%`,
                top: `${14 + ((index * 37) % 58)}%`,
                animationDelay: `${index * 90}ms`,
              }}
            >
              {num}
            </span>
          ))}
          <span className="lotto-drum-glass" />
        </div>
      ) : (
        <div className="flex flex-wrap justify-center gap-2.5">
          {draws.length > 0
            ? draws.map((num, i) => {
                const hit = picks.includes(num);
                return (
                  <motion.span
                    key={`${result?.id}-${num}-${i}`}
                    initial={{ y: -48, scale: 0.4, opacity: 0, rotate: -35 }}
                    animate={{ y: 0, scale: 1, opacity: 1, rotate: 0 }}
                    transition={{ delay: i * 0.11, type: "spring", bounce: 0.45 }}
                    className={`lucky-ball ${hit ? "is-hit" : ""}`}
                  >
                    {num}
                  </motion.span>
                );
              })
            : [0, 1, 2, 3, 4].map((i) => (
                <span key={i} className="lucky-ball is-idle">
                  ?
                </span>
              ))}
        </div>
      )}
      <ArcadeStatus>
        {rolling
          ? "Drawing five numbers…"
          : result
            ? `${result.roll} match${result.roll === 1 ? "" : "es"} · your picks ${picks.join(", ")}`
            : "Pick 1–5 numbers from 0–99"}
      </ArcadeStatus>
    </div>
  );
};

const VIEWS = {
  coin: CoinView,
  war: WarView,
  rps: RpsView,
  plinko: PlinkoBoard,
  wheel: WheelView,
  crash: CrashView,
  mines: MinesView,
  roulette: RouletteView,
  lotto: LuckyView,
};

/** Result stage for the arcade modes (the dice modes keep using DiceRoller). */
const ArcadeStage = ({ mode, rolling, result }) => {
  const View = VIEWS[mode] ?? CoinView;
  return (
    <motion.div
      key={mode}
      initial={{ opacity: 0, scale: 0.96, y: 8 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className="w-full flex items-center justify-center min-h-[240px]"
    >
      <View rolling={Boolean(rolling) && !result} result={result} />
    </motion.div>
  );
};

export default ArcadeStage;
