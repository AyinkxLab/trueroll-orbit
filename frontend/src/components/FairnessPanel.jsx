import { useState } from "react";
import { ShieldCheck, Lock, KeyRound, Eye, CheckCircle2, XCircle } from "lucide-react";
import { getGame } from "../lib/contract";
import { verifyGame } from "../lib/fairness";

const STEPS = [
  {
    icon: Lock,
    title: "Both sides commit first",
    body: "You send SHA-256(your secret). The house has already published SHA-256(its secret). Neither side can change its number after seeing the other.",
  },
  {
    icon: KeyRound,
    title: "Secrets are revealed",
    body: "After the bet is escrowed you reveal your secret; the house bot reveals its secret. The contract checks both hashes before paying anything.",
  },
  {
    icon: Eye,
    title: "Anyone can recompute the outcome",
    body: "XOR the two secrets, take two big-endian words mod 6 + 1. That is the dice roll — no oracle, no server deciding who won.",
  },
];

const FairnessPanel = () => {
  const [gameId, setGameId] = useState("");
  const [playerSecret, setPlayerSecret] = useState("");
  const [houseSecret, setHouseSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  const runVerify = async (event) => {
    event.preventDefault();
    setError("");
    setResult(null);
    const id = Number.parseInt(gameId, 10);
    if (!Number.isFinite(id) || id <= 0) {
      setError("Enter a valid game ID.");
      return;
    }
    setBusy(true);
    try {
      const game = await getGame(id);
      if (!game) {
        setError(`Game #${id} was not found.`);
        return;
      }
      const check = await verifyGame({ game, playerSecret, houseSecret });
      setResult({ id, check });
    } catch (e) {
      setError(e?.message || "Could not verify this game.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="fairness" className="stage p-8 sm:p-10 fade-up">
      <div className="flex items-center gap-3 mb-2">
        <ShieldCheck className="w-5 h-5 text-primary" />
        <h2 className="text-2xl font-black tracking-tighter">How fairness works</h2>
      </div>
      <p className="text-sm text-muted mb-8 max-w-2xl">
        Provably fair commit-reveal on Soroban. No house edge hidden in a server — the
        outcome is arithmetic on two secrets that were locked in before the bet.
      </p>

      <div className="grid md:grid-cols-3 gap-4 mb-10">
        {STEPS.map(({ icon: Icon, title, body }, index) => (
          <div
            key={title}
            className="rounded-2xl border border-white/5 bg-white/[0.02] p-5 lift"
            style={{ animationDelay: `${index * 80}ms` }}
          >
            <div className="flex items-center gap-2 mb-3">
              <span className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                <Icon className="w-4 h-4 text-primary" />
              </span>
              <span className="text-[9px] font-black uppercase tracking-[0.24em] text-muted">
                Step {index + 1}
              </span>
            </div>
            <h3 className="text-sm font-black mb-1.5">{title}</h3>
            <p className="text-xs text-muted leading-relaxed">{body}</p>
          </div>
        ))}
      </div>

      <form
        noValidate
        onSubmit={runVerify}
        className="rounded-2xl border border-primary/15 bg-primary/[0.03] p-5 sm:p-6"
        aria-label="Verify a game"
      >
        <div className="flex items-center gap-2 mb-1">
          <KeyRound className="w-4 h-4 text-primary" />
          <h3 className="text-sm font-black">Verify a game yourself</h3>
        </div>
        <p className="text-[11px] text-muted mb-4">
          Paste the game ID and the two revealed secrets (from the game page, your history
          or the house bot logs). We re-hash both against the chain and recompute the
          dice.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            type="number"
            min={1}
            inputMode="numeric"
            value={gameId}
            onChange={(e) => setGameId(e.target.value)}
            placeholder="Game ID"
            aria-label="Game ID"
            className="px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm font-bold placeholder:text-muted/50"
          />
          <input
            type="text"
            value={playerSecret}
            onChange={(e) => setPlayerSecret(e.target.value)}
            placeholder="Player secret (hex)"
            aria-label="Player secret hex"
            className="px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs font-mono placeholder:text-muted/50"
          />
          <input
            type="text"
            value={houseSecret}
            onChange={(e) => setHouseSecret(e.target.value)}
            placeholder="House secret (hex)"
            aria-label="House secret hex"
            className="px-3 py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs font-mono placeholder:text-muted/50"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="mt-4 px-5 py-2.5 rounded-xl bg-primary/15 border border-primary/30 text-primary text-[10px] font-black uppercase tracking-widest hover:bg-primary/20 disabled:opacity-50"
        >
          {busy ? "Verifying…" : "Verify game"}
        </button>

        {error && (
          <p role="alert" className="mt-3 text-xs font-bold text-amber-300">
            {error}
          </p>
        )}
        {result && (
          <div
            role="status"
            className={`mt-4 rounded-xl border p-4 text-xs ${
              result.check.ok
                ? "border-secondary/30 bg-secondary/10 text-secondary"
                : "border-amber-300/30 bg-amber-300/10 text-amber-200"
            }`}
          >
            <p className="flex items-center gap-2 font-black mb-1">
              {result.check.ok ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <XCircle className="w-4 h-4" />
              )}
              {result.check.ok
                ? `Game #${result.id} verified — dice ${result.check.die1}${result.check.die2 ? ` & ${result.check.die2}` : ""}`
                : `Game #${result.id} did not verify`}
            </p>
            {result.check.issues.map((issue) => (
              <p key={issue} className="opacity-90">
                • {issue}
              </p>
            ))}
          </div>
        )}
      </form>
    </section>
  );
};

export default FairnessPanel;
