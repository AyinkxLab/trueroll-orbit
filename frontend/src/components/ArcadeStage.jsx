import { motion } from "framer-motion";
import { COIN_SIDES, PLINKO_MULTIPLIERS, RPS_MOVES, WHEEL_MULTIPLIERS } from "../lib/bet";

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

const Pending = ({ label, children }) => (
  <div className="flex flex-col items-center justify-center gap-4 text-center">
    {children ?? (
      <div className="w-12 h-12 rounded-full border-4 border-white/10 border-t-secondary animate-spin" />
    )}
    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
      {label}
    </span>
  </div>
);

/* ── Coin Flip ─────────────────────────────────────────────────────── */
const CoinView = ({ rolling, result }) => {
  const landed = result ? COIN_SIDES[result.roll] : null;
  if (rolling) {
    return (
      <Pending label="Coin is in the air…">
        <div className="coin-scene">
          <div className="coin coin-flipping">
            <span className="coin-face">H</span>
          </div>
          <div className="coin-shadow" />
        </div>
      </Pending>
    );
  }
  return (
    <div className="coin-scene">
      <motion.div
        key={result ? result.roll : "idle"}
        initial={{ rotateX: 900, y: -90, scale: 0.7 }}
        animate={{ rotateX: 0, y: 0, scale: 1 }}
        transition={{ duration: 0.9, type: "spring", bounce: 0.45 }}
        className={`coin ${landed === "Heads" ? "coin-heads" : landed === "Tails" ? "coin-tails" : "coin-idle"}`}
      >
        <span className="coin-face">
          {landed === "Heads" ? "H" : landed === "Tails" ? "T" : "?"}
        </span>
      </motion.div>
      <div className="coin-shadow" />
      {landed && (
        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.55 }}
          className="text-[10px] font-black uppercase tracking-[0.25em] text-primary mt-3"
        >
          {landed}
        </motion.p>
      )}
    </div>
  );
};

/* ── Higher / Lower (War) ──────────────────────────────────────────── */
const PlayingCard = ({ value, label, highlight, delay = 0, rolling }) => (
  <div className="flex flex-col items-center gap-2">
    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
      {label}
    </span>
    <div className="card-scene">
      <motion.div
        key={rolling ? `rolling-${label}` : `${label}-${value ?? 0}`}
        initial={rolling ? { y: -40, rotate: -8, opacity: 0 } : { rotateY: 180, y: -24 }}
        animate={
          rolling
            ? { y: [-8, 8, -8], rotate: [-4, 4, -4], opacity: 1 }
            : { rotateY: 0, y: 0 }
        }
        transition={
          rolling
            ? { duration: 0.7, repeat: Infinity, delay }
            : { duration: 0.6, delay, type: "spring", bounce: 0.3 }
        }
        className={`playing-card ${highlight ? "playing-card-win" : ""} ${rolling ? "playing-card-back" : ""}`}
      >
        {rolling ? (
          <span className="playing-card-back-mark">♠</span>
        ) : (
          <span className="flex flex-col items-center leading-none">
            <span className="text-3xl font-black">
              {value ? CARD_LABELS[value] : "–"}
            </span>
            <span className="text-lg opacity-70">♠</span>
          </span>
        )}
      </motion.div>
    </div>
  </div>
);

const WarView = ({ rolling, result }) => (
  <div className="flex items-center gap-6 sm:gap-10">
    <PlayingCard
      value={result?.roll}
      label="You"
      highlight={result?.won}
      delay={0.05}
      rolling={rolling}
    />
    <div className="flex flex-col items-center gap-1">
      <span className="text-xs font-black text-muted">VS</span>
      <span className="text-xl">⚔️</span>
    </div>
    <PlayingCard value={result?.rollTwo} label="House" delay={0.18} rolling={rolling} />
    {rolling && (
      <span className="sr-only" role="status">
        Dealing cards…
      </span>
    )}
  </div>
);

/* ── Rock Paper Scissors ───────────────────────────────────────────── */
const RpsHand = ({ icon, label, rolling, delay = 0, winner }) => (
  <div className="flex flex-col items-center gap-2">
    <motion.span
      key={rolling ? `rps-${label}` : `${label}-${icon}`}
      animate={
        rolling
          ? { y: [0, -18, 0], rotate: [-12, 12, -12], scale: [1, 1.08, 1] }
          : { y: [0, -16, 0], scale: [1.25, 1], rotate: 0 }
      }
      transition={
        rolling
          ? { duration: 0.45, repeat: Infinity, delay }
          : { duration: 0.45, type: "spring", bounce: 0.5 }
      }
      className={`text-6xl inline-block ${winner ? "drop-shadow-[0_0_24px_rgba(184,242,109,0.7)]" : ""}`}
    >
      {icon}
    </motion.span>
    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
      {label}
    </span>
  </div>
);

const RpsView = ({ rolling, result }) => (
  <div className="flex flex-col items-center gap-2">
    <div className="flex items-center gap-8 sm:gap-12">
      <RpsHand
        icon={result ? RPS_ICONS[result.roll] : "✊"}
        label={result ? `You · ${RPS_MOVES[result.roll]}` : "You"}
        rolling={rolling}
        winner={result?.won}
      />
      <span className="text-xs font-black text-muted">VS</span>
      <RpsHand
        icon={result ? RPS_ICONS[result.rollTwo] : "✊"}
        label={result ? `House · ${RPS_MOVES[result.rollTwo]}` : "House"}
        rolling={rolling}
        delay={0.15}
      />
    </div>
    {rolling && (
      <span className="text-[10px] font-black uppercase tracking-widest text-muted">
        Rock… paper… scissors… shoot!
      </span>
    )}
  </div>
);

/* ── Plinko ────────────────────────────────────────────────────────── */
const PlinkoBoard = ({ rolling, result }) => {
  const bin = result?.roll;
  const rows = 7;
  return (
    <div className="w-full max-w-2xl flex flex-col items-center">
      <div className="relative w-full h-52">
        {/* peg pyramid */}
        <div className="absolute inset-0 flex flex-col items-center justify-start gap-4 pt-2">
          {Array.from({ length: rows }, (_, row) => (
            <div key={row} className="flex gap-4 sm:gap-6">
              {Array.from({ length: row + 3 }, (_, col) => (
                <span
                  key={col}
                  className={`w-1.5 h-1.5 rounded-full ${
                    rolling ? "bg-primary/60 plinko-peg-pulse" : "bg-white/25"
                  }`}
                  style={{ animationDelay: `${(row + col) * 45}ms` }}
                />
              ))}
            </div>
          ))}
        </div>
        {rolling && (
          <motion.div
            key="ball"
            initial={{ top: 0, left: "50%" }}
            animate={{
              top: [0, 30, 60, 90, 120, 150, 180],
              left: ["50%", "42%", "56%", "40%", "58%", "44%", "53%"],
              rotate: [0, 120, 240, 360, 480, 600, 720],
            }}
            transition={{ duration: 1.7, repeat: Infinity, ease: "easeInOut" }}
            className="absolute -ml-2 w-4 h-4 rounded-full bg-gradient-to-br from-[#fff2a8] to-[#f6b73c] shadow-[0_0_18px_rgba(246,183,60,0.8)]"
          />
        )}
        {!rolling && result && (
          <motion.div
            key={`land-${bin}`}
            initial={{ top: 0, scale: 0.8, opacity: 0.6 }}
            animate={{ top: 180, scale: 1, opacity: 1 }}
            transition={{ duration: 0.8, ease: "bounceOut" }}
            className="absolute w-4 h-4 -ml-2 rounded-full bg-gradient-to-br from-[#fff2a8] to-[#f6b73c] shadow-[0_0_18px_rgba(246,183,60,0.8)]"
            style={{ left: `${((bin + 0.5) / PLINKO_MULTIPLIERS.length) * 100}%` }}
          />
        )}
        {!rolling && !result && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-2xl opacity-30">🟡</span>
          </div>
        )}
      </div>
      <div className="grid grid-cols-9 gap-1.5 w-full">
        {PLINKO_MULTIPLIERS.map((mult, index) => {
          const active = result && bin === index;
          return (
            <motion.div
              key={index}
              animate={active ? { scale: [1, 1.18, 1.05], y: [0, -4, 0] } : { scale: 1 }}
              transition={{ duration: 0.45, delay: 0.75 }}
              className={`py-3 rounded-lg text-center text-[11px] font-black border transition-colors ${
                active
                  ? "bg-secondary text-black border-secondary shadow-[0_0_22px_rgba(74,222,128,0.5)]"
                  : bin !== undefined && bin !== index
                    ? "bg-white/2 border-white/5 text-muted opacity-50"
                    : "bg-white/5 border-white/10 text-white/70"
              }`}
            >
              {mult}×
            </motion.div>
          );
        })}
      </div>
      {rolling && (
        <p className="mt-4 text-[10px] font-black uppercase tracking-widest text-muted">
          Ball is bouncing through the pegs…
        </p>
      )}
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
  const targetRotation = segment !== undefined ? 360 * 5 - (segment * 30 + 15) : 0;
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative w-56 h-56">
        <div className="absolute -top-1 left-1/2 -translate-x-1/2 z-10 text-xl drop-shadow">
          ▼
        </div>
        <motion.div
          key={rolling ? "spinning" : `seg-${segment ?? "idle"}`}
          animate={
            rolling
              ? { rotate: 360 * 6 }
              : result
                ? { rotate: targetRotation }
                : { rotate: targetRotation }
          }
          transition={
            rolling
              ? { duration: 0.9, repeat: Infinity, ease: "linear" }
              : { duration: 2.2, ease: [0.15, 0.85, 0.2, 1] }
          }
          className="wheel-disc"
          style={{ background: WHEEL_GRADIENT }}
        >
          {WHEEL_MULTIPLIERS.map((mult, index) => (
            <span
              key={index}
              className="wheel-label"
              style={{ transform: `rotate(${index * 30 + 15}deg) translateY(-88px)` }}
            >
              {mult}×
            </span>
          ))}
        </motion.div>
        <div className="absolute inset-0 m-auto w-14 h-14 rounded-full bg-[#0a130c] border-2 border-primary/40 flex items-center justify-center text-2xl">
          🎯
        </div>
      </div>
      {rolling ? (
        <span className="text-[10px] font-black uppercase tracking-widest text-muted">
          The wheel is spinning…
        </span>
      ) : (
        <div className="text-3xl font-black tracking-tighter">
          {segment !== undefined ? `${WHEEL_MULTIPLIERS[segment]}×` : "12 segments"}
        </div>
      )}
    </div>
  );
};

/* ── Crash ─────────────────────────────────────────────────────────── */
const CrashView = ({ rolling, result }) => {
  if (rolling) {
    return (
      <Pending label="Rocket is climbing…">
        <div className="relative w-72 h-40 overflow-hidden rounded-2xl border border-white/10 bg-[#081009]">
          <div className="crash-grid" />
          <motion.div
            animate={{
              x: [0, 70, 150, 240],
              y: [10, -10, -30, -70],
              rotate: [10, 22, 30, 35],
            }}
            transition={{ duration: 2, repeat: Infinity, ease: "easeOut" }}
            className="absolute left-4 bottom-8 text-5xl"
          >
            🚀
          </motion.div>
          <motion.div
            animate={{ opacity: [0.2, 0.9, 0.2] }}
            transition={{ duration: 0.8, repeat: Infinity }}
            className="absolute right-4 top-4 text-2xl font-black text-primary"
          >
            ↑
          </motion.div>
        </div>
      </Pending>
    );
  }
  const crash = result ? (result.rollTwo / 100).toFixed(2) : null;
  const target = result ? (result.playerGuess / 10).toFixed(1) : null;
  return (
    <div className="flex flex-col items-center gap-2">
      <motion.div
        key={result ? `${result.rollTwo}-${result.roll}` : "idle"}
        initial={{ opacity: 0, y: 16 }}
        animate={
          result?.won
            ? { opacity: 1, y: 0, x: [0, 8, -4, 8, 0] }
            : { opacity: 1, y: [0, -6, 0, 4, 0], x: [0, -8, 8, -5, 0] }
        }
        transition={{
          duration: result?.won ? 1.4 : 0.5,
          repeat: result?.won ? Infinity : 0,
        }}
        className="text-6xl"
      >
        {result ? (result.won ? "🚀" : "💥") : "🚀"}
      </motion.div>
      {result && (
        <>
          <motion.span
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: 0.25, type: "spring", bounce: 0.5 }}
            className={`text-4xl font-black tracking-tighter ${result.won ? "text-secondary" : "text-amber-300"}`}
          >
            {crash}×
          </motion.span>
          <span className="text-[10px] font-black uppercase tracking-widest text-muted">
            Crash point · your target {target}×
          </span>
        </>
      )}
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
    <div className="w-full max-w-sm">
      {rolling && (
        <p className="text-center text-[10px] font-black uppercase tracking-widest text-muted mb-3">
          Sweeping the minefield…
        </p>
      )}
      <div className="grid grid-cols-5 gap-2">
        {Array.from({ length: 25 }, (_, tile) => {
          const isMine = result ? (mask >> tile) & 1 : 0;
          const isPick = picks.includes(tile);
          const revealed = Boolean(result);
          return (
            <motion.div
              key={tile}
              initial={rolling ? { rotateY: 0 } : false}
              animate={
                rolling
                  ? { rotateY: [0, 180, 360], scale: [1, 0.92, 1] }
                  : revealed
                    ? { rotateY: 0, scale: [1.2, 1] }
                    : { rotateY: 0 }
              }
              transition={
                rolling
                  ? {
                      duration: 1.1,
                      repeat: Infinity,
                      delay: ((tile % 5) + Math.floor(tile / 5)) * 55,
                    }
                  : { duration: 0.35, delay: revealed ? (tile % 7) * 30 : 0 }
              }
              className={`aspect-square rounded-xl flex items-center justify-center text-lg border ${
                revealed
                  ? isMine && isPick
                    ? "bg-amber-400/80 border-amber-200"
                    : isPick
                      ? "bg-secondary text-black border-secondary shadow-[0_0_18px_rgba(74,222,128,0.45)]"
                      : isMine
                        ? "bg-white/10 border-white/10"
                        : "bg-white/2 border-white/5"
                  : "bg-white/5 border-white/10"
              }`}
            >
              {revealed ? (isMine ? "💣" : isPick ? "💎" : "") : rolling ? "?" : tile + 1}
            </motion.div>
          );
        })}
      </div>
      {result && (
        <p className="text-center text-[10px] font-black uppercase tracking-widest text-muted mt-3">
          {result.rollTwo}/3 picks were safe
        </p>
      )}
    </div>
  );
};

/* ── Lucky 100 lottery ─────────────────────────────────────────────── */
const _LottoView = ({ rolling, result }) => {
  if (rolling) {
    return (
      <Pending label="Drawing the lucky number…">
        <div className="lotto-drum">
          {[7, 23, 42, 68, 91, 15, 54].map((num, index) => (
            <span
              key={num}
              className="lotto-ball"
              style={{
                left: `${18 + ((index * 29) % 64)}%`,
                top: `${14 + ((index * 37) % 58)}%`,
                animationDelay: `${index * 90}ms`,
              }}
            >
              {num}
            </span>
          ))}
          <span className="lotto-drum-glass" />
        </div>
      </Pending>
    );
  }
  return (
    <div className="flex items-center gap-6 sm:gap-10">
      <div className="flex flex-col items-center gap-2">
        <motion.div
          key={result ? `draw-${result.roll}` : "draw-idle"}
          initial={{ y: -100, rotate: -200, scale: 0.5, opacity: 0 }}
          animate={{ y: 0, rotate: 0, scale: 1, opacity: 1 }}
          transition={{ duration: 0.85, type: "spring", bounce: 0.55 }}
          className="w-24 h-24 rounded-full bg-gradient-to-br from-[#ffffff] to-[#c9d4cb] text-black flex items-center justify-center text-4xl font-black shadow-[0_10px_30px_rgba(0,0,0,0.5),inset_0_-8px_12px_rgba(0,0,0,0.15)]"
        >
          {result ? result.roll : "?"}
        </motion.div>
        <span className="text-[10px] font-black uppercase tracking-widest text-muted">
          Drawn
        </span>
      </div>
      <div className="flex flex-col items-center gap-2">
        <div className="w-24 h-24 rounded-full bg-white/5 border-2 border-white/15 flex items-center justify-center text-4xl font-black text-white/80">
          {result ? result.playerGuess : "?"}
        </div>
        <span className="text-[10px] font-black uppercase tracking-widest text-muted">
          Your pick
        </span>
      </div>
    </div>
  );
};

const RouletteView = ({ rolling, result }) => {
  const reds = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
  const spin = result?.roll ?? 0;
  const tone =
    spin === 0 ? "bg-emerald-600" : reds.includes(spin) ? "bg-red-600" : "bg-neutral-900";
  return (
    <div className="flex flex-col items-center gap-4">
      <div
        className={`w-32 h-32 rounded-full border-4 border-white/20 flex items-center justify-center text-5xl font-black shadow-[0_18px_50px_rgba(0,0,0,0.5)] ${
          rolling
            ? "animate-spin border-dashed bg-white/10 text-white/40"
            : `${tone} text-white`
        }`}
      >
        {rolling ? "?" : result ? spin : "?"}
      </div>
      <p className="text-[10px] font-black uppercase tracking-[0.24em] text-muted">
        {rolling
          ? "Spinning the wheel…"
          : result
            ? `Roulette · ${spin}`
            : "Place your bet to spin"}
      </p>
    </div>
  );
};

const LuckyView = ({ rolling, result }) => {
  const draws = result?.draws ?? [];
  const picks = result?.picks ?? [];
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="flex flex-wrap justify-center gap-2">
        {rolling || !result
          ? [0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className="w-12 h-12 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-xl font-black text-white/40 animate-pulse"
                style={{ animationDelay: `${i * 120}ms` }}
              >
                ?
              </span>
            ))
          : draws.map((num, i) => {
              const hit = picks.includes(num);
              return (
                <motion.span
                  key={`${num}-${i}`}
                  initial={{ y: -40, scale: 0.5, opacity: 0 }}
                  animate={{ y: 0, scale: 1, opacity: 1 }}
                  transition={{ delay: i * 0.1, type: "spring", bounce: 0.45 }}
                  className={`w-13 h-13 w-[3.25rem] h-[3.25rem] rounded-full flex items-center justify-center text-xl font-black ${
                    hit
                      ? "bg-primary text-[#071008] shadow-[0_0_24px_rgba(184,242,109,0.55)]"
                      : "bg-white/10 text-white/60"
                  }`}
                >
                  {num}
                </motion.span>
              );
            })}
      </div>
      {result && (
        <p className="text-[10px] font-black uppercase tracking-[0.24em] text-primary">
          {result.roll} match{result.roll === 1 ? "" : "es"} · your picks{" "}
          {picks.join(", ")}
        </p>
      )}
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
  lotto: LuckyView,
  roulette: RouletteView,
};

/** Result stage for the arcade modes (the dice modes keep using DiceRoller). */
const ArcadeStage = ({ mode, rolling, result }) => {
  const View = VIEWS[mode] ?? CoinView;
  return (
    <div className="w-full flex items-center justify-center min-h-[220px]">
      <View rolling={rolling && !result} result={result} />
    </div>
  );
};

export default ArcadeStage;
