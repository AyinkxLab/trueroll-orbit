import { useEffect, useState } from "react";
import { BarChart3, Coins, Layers, ShieldCheck } from "lucide-react";
import { API_URL } from "../lib/api";

const xlm = (stroops) =>
  (Number(stroops || 0) / 10_000_000).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  });

const StatsBar = ({ apiUrl = API_URL, token = "xlm" }) => {
  const [stats, setStats] = useState(null);
  const symbol = token === "usdc" ? "USDC" : "XLM";
  const table = stats?.tokens?.[token] ?? null;

  useEffect(() => {
    let active = true;
    const load = () =>
      fetch(`${apiUrl}/api/stats`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => active && data && setStats(data))
        .catch(() => {});
    load();
    const timer = setInterval(load, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [apiUrl]);

  const cells = [
    {
      label: "Games played",
      value: stats ? Number(stats.totalGames || 0).toLocaleString() : "—",
      icon: Layers,
    },
    {
      label: `${symbol} volume (sample)`,
      value: stats ? `${xlm(table ? table.volumeStroops : 0)} ${symbol}` : "—",
      icon: Coins,
    },
    {
      label: `${symbol} paid out (sample)`,
      value: stats ? `${xlm(table ? table.paidOutStroops : 0)} ${symbol}` : "—",
      icon: BarChart3,
    },
    {
      label: "House commitment",
      value: stats?.houseCommit
        ? `${String(stats.houseCommit).slice(0, 10)}…`
        : "Pending",
      icon: ShieldCheck,
    },
  ];

  return (
    <section
      aria-label="Live protocol stats"
      className="grid grid-cols-2 lg:grid-cols-4 gap-3 w-full"
    >
      {cells.map(({ label, value, icon: Icon }, index) => (
        <div
          key={label}
          className="fade-up rounded-2xl border border-white/5 bg-white/[0.025] backdrop-blur px-4 py-3 flex items-center gap-3 lift"
          style={{ animationDelay: `${index * 60}ms` }}
        >
          <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="text-[8px] font-black uppercase tracking-[0.22em] text-muted truncate">
              {label}
            </p>
            <p className="text-sm font-black tracking-tight truncate">{value}</p>
          </div>
        </div>
      ))}
    </section>
  );
};

export default StatsBar;
