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

const Pending = ({ label }) => (
  <div className="flex flex-col items-center justify-center gap-3 text-center">
    <div className="w-12 h-12 rounded-full border-4 border-white/10 border-t-secondary animate-spin" />
    <span className="text-[10px] font-black uppercase tracking-widest text-muted">
      {label}
    </span>
  </div>
);

const CoinView = ({ rolling, result }) => {
  if (rolling) return <Pending label="Flipping the coin…" />;
  const landed = result ? COIN_SIDES[result.roll] : null;
  return (
    <motion.div
      key={result ? result.roll : "idle"}
      initial={{ rotateX: 720, scale: 0.7 }}
      animate={{ rotateX: 0, scale: 1 }}
      transition={{ duration: 0.7 }}
      className={`w-32 h-32 rounded-full flex items-center justify-center border-4 text-2xl font-black ${
        landed === "Heads"
          ? "bg-amber-300 text-black border-amber-100"
          : "bg-slate-200 text-slate-900 border-white"
      }`}
    >
      {landed === "Heads" ? "H" : landed === "Tails" ? "T" : "?"}
    </motion.div>
  );
};

const WarView = ({ rolling, result }) => {
  if (rolling) return <Pending label="Dealing cards…" />;
  const you = result?.roll;
  const house = result?.rollTwo;
  const card = (value, label, highlight) => (
    <div className="flex flex-col items-center gap-2">
      <span className="text-[10px] font-black uppercase tracking-widest text-muted">
        {label}
      </span>
      <div
        className={`w-20 h-28 rounded-2xl border-2 flex items-center justify-center text-3xl font-black ${
          highlight ? "bg-white text-black border-white" : "bg-white/5 border-white/15"
        }`}
      >
        {value ? CARD_LABELS[value] : "–"}
      </div>
    </div>
  );
  return (
    <motion.div
      key={result ? `${you}-${house}` : "idle"}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex items-center gap-6"
    >
      {card(you, "You", result?.won)}
      <span className="text-xs font-black text-muted">VS</span>
      {card(house, "House", false)}
    </motion.div>
  );
};

const RpsView = ({ rolling, result }) => {
  if (rolling) return <Pending label="Showing hands…" />;
  return (
    <motion.div
      key={result ? `${result.roll}-${result.rollTwo}` : "idle"}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex items-center gap-8"
    >
      <div className="flex flex-col items-center gap-2">
        <span className="text-6xl">{result ? RPS_ICONS[result.roll] : "✊"}</span>
        <span className="text-[10px] font-black uppercase tracking-widest text-muted">
          {result ? `You · ${RPS_MOVES[result.roll]}` : "You"}
        </span>
      </div>
      <span className="text-xs font-black text-muted">VS</span>
      <div className="flex flex-col items-center gap-2">
        <span className="text-6xl">{result ? RPS_ICONS[result.rollTwo] : "✋"}</span>
        <span className="text-[10px] font-black uppercase tracking-widest text-muted">
          {result ? `House · ${RPS_MOVES[result.rollTwo]}` : "House"}
        </span>
      </div>
    </motion.div>
  );
};

const PlinkoView = ({ rolling, result }) => {
  const bin = result?.roll;
  return (
    <div className="w-full max-w-2xl">
      <div className="flex justify-center mb-4 h-8">
        {rolling ? (
          <motion.span
            animate={{ y: [0, 14, 0], rotate: [0, 180, 360] }}
            transition={{ repeat: Infinity, duration: 0.8 }}
            className="text-2xl"
          >
            🟡
          </motion.span>
        ) : (
          <span className="text-2xl opacity-30">·</span>
        )}
      </div>
      <div className="grid grid-cols-4 sm:grid-cols-9 gap-1.5">
        {PLINKO_MULTIPLIERS.map((mult, index) => {
          const active = result && bin === index;
          return (
            <div
              key={index}
              className={`py-3 rounded-lg text-center text-[11px] font-black border transition-all ${
                active
                  ? "bg-secondary text-black border-secondary scale-105"
                  : bin !== undefined && bin !== index
                    ? "bg-white/2 border-white/5 text-muted opacity-50"
                    : "bg-white/5 border-white/10 text-white/70"
              }`}
            >
              {mult}×
            </div>
          );
        })}
      </div>
    </div>
  );
};

const WheelView = ({ rolling, result }) => {
  const segment = result?.roll;
  return (
    <div className="flex flex-col items-center gap-4">
      {rolling ? (
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 0.9, ease: "linear" }}
          className="w-16 h-16 rounded-full border-4 border-secondary border-dashed"
        />
      ) : (
        <div className="text-4xl font-black tracking-tighter">
          {segment !== undefined ? `${WHEEL_MULTIPLIERS[segment]}×` : "12 segments"}
        </div>
      )}
      <div className="grid grid-cols-6 gap-1.5 max-w-md">
        {WHEEL_MULTIPLIERS.map((mult, index) => {
          const active = segment === index;
          return (
            <div
              key={index}
              className={`w-10 h-10 rounded-full flex items-center justify-center text-[10px] font-black border ${
                active
                  ? "bg-secondary text-black border-secondary scale-110"
                  : segment !== undefined && !active
                    ? "bg-white/2 border-white/5 text-muted opacity-50"
                    : "bg-white/5 border-white/10 text-white/70"
              }`}
            >
              {mult}×
            </div>
          );
        })}
      </div>
    </div>
  );
};

const CrashView = ({ rolling, result }) => {
  if (rolling) return <Pending label="Rocket is climbing…" />;
  const crash = result ? (result.rollTwo / 100).toFixed(2) : null;
  const target = result ? (result.playerGuess / 10).toFixed(1) : null;
  return (
    <motion.div
      key={result ? `${result.rollTwo}-${result.roll}` : "idle"}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center gap-2"
    >
      <motion.span
        animate={{ x: result?.won ? [0, 20, 0] : [0, 8, -4, 0] }}
        transition={{ duration: 1.2, repeat: Infinity }}
        className="text-5xl"
      >
        {result?.won ? "🚀" : "💥"}
      </motion.span>
      {result && (
        <>
          <span
            className={`text-4xl font-black tracking-tighter ${result.won ? "text-secondary" : "text-amber-300"}`}
          >
            {crash}×
          </span>
          <span className="text-[10px] font-black uppercase tracking-widest text-muted">
            Crash point · your target {target}×
          </span>
        </>
      )}
    </motion.div>
  );
};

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
          Sweeping the board…
        </p>
      )}
      <div className="grid grid-cols-5 gap-2">
        {Array.from({ length: 25 }, (_, tile) => {
          const isMine = result ? (mask >> tile) & 1 : 0;
          const isPick = picks.includes(tile);
          const revealed = Boolean(result);
          return (
            <div
              key={tile}
              className={`aspect-square rounded-xl flex items-center justify-center text-lg border transition-all ${
                revealed
                  ? isMine && isPick
                    ? "bg-amber-400/80 border-amber-200"
                    : isPick
                      ? "bg-secondary text-black border-secondary"
                      : isMine
                        ? "bg-white/10 border-white/10"
                        : "bg-white/2 border-white/5"
                  : "bg-white/5 border-white/10"
              }`}
            >
              {revealed ? (isMine ? "💣" : isPick ? "💎" : "") : rolling ? "?" : tile + 1}
            </div>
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

const LottoView = ({ rolling, result }) => {
  if (rolling) return <Pending label="Drawing the lucky number…" />;
  return (
    <div className="flex items-center gap-6">
      <div className="flex flex-col items-center gap-2">
        <div className="w-24 h-24 rounded-full bg-white text-black flex items-center justify-center text-4xl font-black">
          {result ? result.roll : "?"}
        </div>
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

const VIEWS = {
  coin: CoinView,
  war: WarView,
  rps: RpsView,
  plinko: PlinkoView,
  wheel: WheelView,
  crash: CrashView,
  mines: MinesView,
  lotto: LottoView,
};

/** Result stage for the arcade modes (the dice modes keep using DiceRoller). */
const ArcadeStage = ({ mode, rolling, result }) => {
  const View = VIEWS[mode] ?? CoinView;
  return (
    <div className="w-full flex items-center justify-center min-h-[180px]">
      <View rolling={rolling && !result} result={result} />
    </div>
  );
};

export default ArcadeStage;
