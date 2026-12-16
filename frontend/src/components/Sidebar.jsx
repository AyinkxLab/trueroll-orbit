import { useEffect, useState } from "react";
import {
  Dices,
  Gamepad2,
  History,
  Trophy,
  Bot,
  ShieldCheck,
  Home,
  Copy,
  Check,
  ExternalLink,
  LogOut,
  Gift,
} from "lucide-react";
import { API_URL } from "../lib/api";

const LINKS = [
  { id: "play", label: "Play", icon: Gamepad2 },
  { id: "modes", label: "Games", icon: Dices },
  { id: "feed", label: "Feed", icon: History },
  { id: "leaderboard", label: "Leaders", icon: Trophy },
  { id: "agent", label: "Agent Mode", icon: Bot },
  { id: "fairness", label: "Fairness", icon: ShieldCheck },
];

const short = (value) => (value ? `${value.slice(0, 6)}…${value.slice(-4)}` : "");

const Sidebar = ({ address, onDisconnect, apiUrl = API_URL }) => {
  const [active, setActive] = useState("play");
  const [copied, setCopied] = useState(false);
  const [online, setOnline] = useState(null);

  useEffect(() => {
    let mounted = true;
    fetch(`${apiUrl}/health`)
      .then((res) => mounted && setOnline(res.ok))
      .catch(() => mounted && setOnline(false));
    return () => {
      mounted = false;
    };
  }, [apiUrl]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const ids = ["play", "modes", "feed", "leaderboard", "agent", "fairness"];
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: "-30% 0px -55% 0px", threshold: [0.05, 0.3, 0.6] },
    );
    ids.forEach((id) => {
      const node = document.getElementById(id);
      if (node) observer.observe(node);
    });
    return () => observer.disconnect();
  }, []);

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex fixed left-0 top-0 bottom-0 z-40 w-64 flex-col p-5 border-r border-white/5 bg-[#070c08]/90 backdrop-blur-xl">
        <a href="#play" className="flex items-center gap-3 px-1 py-2 mb-8">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#c8ff7d] to-[#8ee25a] flex items-center justify-center shadow-[0_0_30px_rgba(142,226,90,0.35)]">
            <Dices className="w-6 h-6 text-[#071008]" />
          </div>
          <div>
            <p className="text-lg font-black tracking-tighter leading-none">TRUEROLL</p>
            <p className="text-[9px] font-black uppercase tracking-[0.28em] text-primary mt-1">
              Stellar Testnet
            </p>
          </div>
        </a>

        <nav className="space-y-1.5" aria-label="Primary">
          {LINKS.map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              href={`#${id}`}
              className={`sidebar-link ${active === id ? "active" : ""}`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </a>
          ))}
        </nav>

        <div className="mt-auto space-y-3">
          <div className="rounded-2xl border border-white/5 bg-white/[0.025] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-black uppercase tracking-[0.22em] text-muted">
                Wallet
              </span>
              <span
                className={`flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest ${online === false ? "text-amber-300" : "text-secondary"}`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${online === false ? "bg-amber-300" : "bg-secondary animate-pulse"}`}
                />
                {online === false ? "API offline" : "Testnet live"}
              </span>
            </div>
            {address ? (
              <>
                <p className="font-mono text-xs text-white/80">{short(address)}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={copyAddress}
                    aria-label="Copy wallet address"
                    className="flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-white/5 border border-white/10 text-[9px] font-black uppercase tracking-widest hover:border-primary/40"
                  >
                    {copied ? (
                      <Check className="w-3 h-3 text-primary" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copied ? "Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    onClick={onDisconnect}
                    aria-label="Disconnect wallet"
                    className="flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-white/5 border border-white/10 text-[9px] font-black uppercase tracking-widest hover:border-amber-300/40 hover:text-amber-200"
                  >
                    <LogOut className="w-3 h-3" />
                    Exit
                  </button>
                </div>
                <a
                  href={`https://friendbot.stellar.org/?addr=${address}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 w-full px-2 py-2 rounded-lg bg-primary/10 border border-primary/20 text-[9px] font-black uppercase tracking-widest text-primary hover:bg-primary/15"
                >
                  <Gift className="w-3 h-3" />
                  Fund with Friendbot
                </a>
                <a
                  href={`https://stellar.expert/explorer/testnet/account/${address}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 text-[9px] font-bold uppercase tracking-widest text-muted hover:text-white"
                >
                  View on explorer <ExternalLink className="w-3 h-3" />
                </a>
              </>
            ) : (
              <>
                <p className="text-[11px] text-muted leading-relaxed">
                  Connect Varial on Testnet to bet testnet XLM.
                </p>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event("trueroll:connect"))}
                  className="w-full px-3 py-2.5 rounded-xl bg-gradient-to-br from-[#c8ff7d] to-[#8ee25a] text-[#071008] text-[10px] font-black uppercase tracking-widest"
                >
                  Connect wallet
                </button>
              </>
            )}
          </div>
          <p className="text-[8px] font-bold uppercase tracking-[0.2em] text-muted/60 text-center">
            Play money · Unaudited testnet
          </p>
        </div>
      </aside>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 flex items-center justify-around px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-[#070c08]/95 backdrop-blur-xl border-t border-white/5"
      >
        {LINKS.map(({ id, label, icon: Icon }) => (
          <a
            key={id}
            href={`#${id}`}
            className={`flex flex-col items-center gap-1 px-2 py-1 rounded-xl text-[8px] font-black uppercase tracking-wider ${
              active === id ? "text-primary" : "text-muted"
            }`}
          >
            <Icon className="w-4 h-4" />
            {label.split(" ")[0]}
          </a>
        ))}
        <a
          href="#play"
          aria-label="Home"
          className="flex flex-col items-center gap-1 px-2 py-1 text-[8px] font-black uppercase tracking-wider text-muted"
        >
          <Home className="w-4 h-4" />
          Home
        </a>
      </nav>
    </>
  );
};

export default Sidebar;
