import { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { API_URL } from "../lib/api";

const short = (value) => (value ? `${value.slice(0, 4)}…${value.slice(-4)}` : "");

const formatAge = (createdAt) => {
  const seconds = Math.max(0, Math.floor((Date.now() - Number(createdAt)) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
};

const AgentPanel = ({ apiUrl = API_URL, pollMs = 5000 }) => {
  const [info, setInfo] = useState(null);
  const [rounds, setRounds] = useState([]);
  const [available, setAvailable] = useState(true);

  useEffect(() => {
    let active = true;
    const loadRounds = async () => {
      try {
        const response = await fetch(`${apiUrl}/api/agent/rounds`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!active) return;
        setRounds(Array.isArray(data.rounds) ? data.rounds : []);
        setAvailable(true);
      } catch {
        if (active) setAvailable(false);
      }
    };
    const loadInfo = async () => {
      try {
        const response = await fetch(`${apiUrl}/api/agent/info`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (active) setInfo(data);
      } catch {
        if (active) setAvailable(false);
      }
    };

    loadInfo();
    loadRounds();
    const timer = setInterval(loadRounds, pollMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [apiUrl, pollMs]);

  const command = `cd agent && npm install && AGENT_SECRET=<testnet-secret> API_URL=${apiUrl} npm start`;

  return (
    <section
      aria-labelledby="agent-mode-title"
      className="w-full max-w-7xl mx-auto px-4 sm:px-6 pb-20 relative z-10"
    >
      <div className="stage p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-4">
          <Bot className="w-5 h-5 text-primary" />
          <h2 id="agent-mode-title" className="text-lg font-black tracking-tighter">
            AGENT MODE (x402)
          </h2>
        </div>
        <p className="text-sm text-muted font-medium max-w-3xl mb-6">
          Autonomous agents can buy a round ticket with testnet USDC over HTTP 402. The
          server returns a commit and a prepared <code>place_bet</code> transaction; the
          agent signs and submits both bets with its own key, so the server never holds
          player funds or keys. Every game mode is available to agents: dice, coin flip,
          higher/lower, rock-paper-scissors, plinko, wheel, crash, mines and Lucky 100.
        </p>

        {info && (
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 text-[10px] uppercase tracking-widest">
            <div className="metric">
              <dt className="text-muted font-black mb-1">Ticket price</dt>
              <dd className="text-white text-base font-black normal-case">
                {info.price}
              </dd>
            </div>
            <div className="metric">
              <dt className="text-muted font-black mb-1">Payment network</dt>
              <dd className="text-white text-base font-black normal-case">
                {info.network}
              </dd>
            </div>
            <div className="metric">
              <dt className="text-muted font-black mb-1">Status</dt>
              <dd className="text-white text-base font-black normal-case">
                {info.enabled ? "Open" : "Disabled"}
              </dd>
            </div>
            <div className="metric">
              <dt className="text-muted font-black mb-1">Fee token</dt>
              <dd className="text-white text-xs font-mono normal-case break-all">
                {info.tokenContractId}
              </dd>
            </div>
          </dl>
        )}

        <div className="mb-6">
          <p className="text-[10px] font-black text-muted uppercase tracking-widest mb-2">
            Run the demo agent
          </p>
          <code className="block w-full overflow-x-auto rounded-xl bg-white/5 border border-white/10 p-4 text-xs text-secondary font-mono">
            {command}
          </code>
        </div>

        <div>
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] font-black text-muted uppercase tracking-widest">
              Recent agent rounds
            </p>
            {!available && (
              <span className="text-[10px] font-bold text-amber-300">
                Agent API unavailable
              </span>
            )}
          </div>
          {rounds.length === 0 ? (
            <p className="text-xs text-muted font-medium">No agent rounds yet.</p>
          ) : (
            <ul className="space-y-2" aria-label="Recent agent rounds">
              {rounds.slice(0, 10).map((round) => (
                <li
                  key={round.roundId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/2 border border-white/5 px-4 py-3 text-[10px] font-bold"
                >
                  <span className="font-mono text-muted">{short(round.player)}</span>
                  <span className="text-white">GUESS {round.guess}</span>
                  <span className="text-muted">
                    {Number(round.wager) / 10_000_000} XLM
                  </span>
                  <span className="text-secondary uppercase">{round.status}</span>
                  <span className="text-muted">{formatAge(round.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
};

export default AgentPanel;
