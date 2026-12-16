import { Flame, Gift } from "lucide-react";
import { fromStroops } from "../lib/contract";

const TARGET = 3;

const startOfTodaySeconds = () => {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.floor(now.getTime() / 1000);
};

const DailyChallenge = ({ settled = [], streak = 0 }) => {
  const dayStart = startOfTodaySeconds();
  const winsToday = settled.filter(
    (game) =>
      game?.status === "Settled" &&
      (game.betType ?? 0) === 0 &&
      game.payout > 0 &&
      Number(game.createdAt || 0) >= dayStart,
  ).length;
  const progress = Math.min(winsToday, TARGET);
  const done = progress >= TARGET;
  const wonToday = settled
    .filter(
      (game) =>
        game?.status === "Settled" &&
        Number(game.createdAt || 0) >= dayStart &&
        game.payout > 0,
    )
    .reduce((total, game) => total + fromStroops(game.payout), 0);

  return (
    <div
      id="challenge"
      className={`rounded-2xl border p-6 ${done ? "border-amber-300/30 bg-amber-300/[0.05]" : "border-white/5 bg-white/[0.025]"}`}
    >
      <div className="flex items-center justify-between mb-3">
        <span className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-muted">
          <Gift className="w-4 h-4 text-primary" /> Daily challenge
        </span>
        <span className="flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-amber-300">
          <Flame className="w-3.5 h-3.5" /> {streak} streak
        </span>
      </div>
      <p className="text-sm font-black mb-1">Win {TARGET} exact rounds today</p>
      <p className="text-[10px] text-muted mb-3">
        Exact-mode wins count toward your streak — three in a row takes the jackpot.
      </p>
      <div className="h-2 rounded-full bg-white/5 overflow-hidden">
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={TARGET}
          aria-valuenow={progress}
          aria-label="Daily challenge progress"
          className="h-full rounded-full bg-gradient-to-r from-[#c8ff7d] to-[#8ee25a] transition-all duration-500"
          style={{ width: `${(progress / TARGET) * 100}%` }}
        />
      </div>
      <div className="flex justify-between mt-2 text-[10px] font-bold text-muted">
        <span>
          {progress}/{TARGET} exact wins
        </span>
        <span>
          {done ? "Challenge complete 🎉" : `+${wonToday.toFixed(2)} XLM won today`}
        </span>
      </div>
    </div>
  );
};

export default DailyChallenge;
