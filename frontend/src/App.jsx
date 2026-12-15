import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Dices,
  History,
  TrendingUp,
  ShieldCheck,
  ArrowRight,
  Activity,
  AlertTriangle,
  ExternalLink,
  Trophy,
  Volume2,
  VolumeX,
  Share2,
  Sparkles,
} from "lucide-react";
import { signTransaction } from "@stellar/freighter-api";
import WalletButton from "./components/WalletButton";
import AgentPanel from "./components/AgentPanel";
import DiceRoller from "./components/DiceRoller";
import {
  MODES,
  describeGame,
  formatRefundWait,
  payoutMultiplier,
  refundStatus,
  validateBetAmount,
} from "./lib/bet";
import { API_URL } from "./lib/api";
import { playLose, playRoll, playWin } from "./lib/sound";
import {
  CONTRACT_ID,
  NETWORK_PASSPHRASE,
  commitHash,
  fromStroops,
  getGame,
  getHouseCommit,
  placeBet,
  randomSecret,
  refund,
  revealPlayer,
  toStroops,
} from "./lib/contract";
import { checkWalletNetwork } from "./lib/wallet-network";

const HISTORY_KEY = "trueroll:games";
const EXPLORER = "https://stellar.expert/explorer/testnet/contract/";
const DICE = [1, 2, 3, 4, 5, 6];
const SUMS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MODE_KEYS = ["exact", "low", "high", "sum"];

const readHistory = () => {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
};

const shortAddress = (address) =>
  address ? `${address.slice(0, 4)}…${address.slice(-4)}` : "";

const formatXlm = (raw) => {
  const value = Number(raw);
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
};

const modeLabel = (item) => {
  if (item.betType === 1) return "LOW 1–3";
  if (item.betType === 2) return "HIGH 4–6";
  if (item.betType === 3) return `SUM ${item.playerGuess}`;
  return `GUESS ${item.playerGuess}`;
};

const App = () => {
  const [address, setAddress] = useState(null);
  const [betAmount, setBetAmount] = useState(25);
  const [mode, setMode] = useState("exact");
  const [guess, setGuess] = useState(null);
  const [phase, setPhase] = useState("idle");
  const [error, setError] = useState("");
  const [game, setGame] = useState(null);
  const [houseCommit, setHouseCommit] = useState(null);
  const [houseCommitStatus, setHouseCommitStatus] = useState("loading");
  const [settled, setSettled] = useState([]);
  const [liveGames, setLiveGames] = useState([]);
  const [leaders, setLeaders] = useState([]);
  const [jackpot, setJackpot] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [autoRounds, setAutoRounds] = useState(3);
  const [autoLeft, setAutoLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const pollRef = useRef(null);
  const diceRefs = useRef([]);
  const autoRef = useRef(false);

  const isRolling = phase === "placing" || phase === "revealing";
  const isAuto = autoLeft > 0;
  const soundRef = useRef(soundOn);
  useEffect(() => {
    soundRef.current = soundOn;
  }, [soundOn]);

  const refreshGame = useCallback(async (gameId) => {
    const next = await getGame(gameId);
    setGame(next);
    return next;
  }, []);

  useEffect(() => {
    let active = true;
    getHouseCommit()
      .then((commit) => {
        if (!active) return;
        setHouseCommit(commit);
        setHouseCommitStatus(commit ? "ready" : "missing");
      })
      .catch(() => {
        if (!active) return;
        setHouseCommit(null);
        setHouseCommitStatus("missing");
      });
    return () => {
      active = false;
    };
  }, []);

  // Load every game this browser played and resolve its on-chain status,
  // staying in sync when another tab updates localStorage.
  useEffect(() => {
    let active = true;
    const loadHistory = () => {
      const ids = [...new Set(readHistory())];
      if (ids.length === 0) {
        if (active) setSettled([]);
        return;
      }
      Promise.all(ids.map((id) => getGame(id).catch(() => null)))
        .then((loaded) => {
          if (active) setSettled(loaded.filter(Boolean));
        })
        .catch(() => {});
    };

    loadHistory();

    const onStorage = (event) => {
      if (event.key !== HISTORY_KEY && event.key !== null) return;
      loadHistory();
    };
    window.addEventListener("storage", onStorage);

    return () => {
      active = false;
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  // Live feed, leaderboard and jackpot from the public API.
  useEffect(() => {
    let active = true;
    const loadFeed = async () => {
      try {
        const res = await fetch(`${API_URL}/api/history?limit=12`);
        if (!res.ok) return;
        const data = await res.json();
        if (active) setLiveGames(Array.isArray(data.games) ? data.games : []);
      } catch {
        /* backend optional */
      }
    };
    const loadMeta = async () => {
      try {
        const [lbRes, houseRes] = await Promise.all([
          fetch(`${API_URL}/api/leaderboard`),
          fetch(`${API_URL}/api/house`),
        ]);
        if (lbRes.ok) {
          const lb = await lbRes.json();
          if (active) setLeaders(Array.isArray(lb.leaders) ? lb.leaders : []);
        }
        if (houseRes.ok) {
          const house = await houseRes.json();
          if (active && Number.isFinite(house.jackpotStroops)) {
            setJackpot(house.jackpotStroops);
          }
        }
      } catch {
        /* backend optional */
      }
    };
    loadFeed();
    loadMeta();
    const feedTimer = setInterval(loadFeed, 8000);
    const metaTimer = setInterval(loadMeta, 15000);
    return () => {
      active = false;
      clearInterval(feedTimer);
      clearInterval(metaTimer);
    };
  }, []);

  // Poll the contract while the house reveal is outstanding.
  useEffect(() => {
    if (phase !== "waiting" || !game) return undefined;
    pollRef.current = setInterval(async () => {
      try {
        const next = await refreshGame(game.id);
        if (next?.status === "Settled" || next?.status === "Refunded") {
          clearInterval(pollRef.current);
          setPhase("idle");
          setSettled((prev) => {
            const others = prev.filter((item) => item.id !== next.id);
            return [next, ...others].slice(0, 5);
          });
          if (soundRef.current && next.status === "Settled") {
            if (next.payout > 0) playWin();
            else playLose();
          }
        }
      } catch {
        /* keep polling */
      }
    }, 5000);

    return () => clearInterval(pollRef.current);
  }, [phase, game, refreshGame]);

  // A wallet can switch networks mid-session: say so instead of "rejected".
  const signWithNetworkCheck = useCallback(async (xdr, options) => {
    try {
      return await signTransaction(xdr, options);
    } catch (e) {
      const mismatch = await checkWalletNetwork(NETWORK_PASSPHRASE);
      if (mismatch) throw new Error(mismatch, { cause: e });
      throw e;
    }
  }, []);

  const chooseMode = (next) => {
    if (isRolling || isAuto) return;
    setMode(next);
    setGuess(null);
    setError("");
  };

  const selectionValid = mode === "low" || mode === "high" ? true : Boolean(guess);
  const effectiveGuess = mode === "sum" ? guess : mode === "exact" ? guess : 0;
  const multiplier = payoutMultiplier(mode, effectiveGuess);
  const potential = betAmount * multiplier;

  const placeSingle = async ({ wait = false } = {}) => {
    const secret = randomSecret();
    const commit = await commitHash(secret);
    if (soundRef.current) playRoll();
    setPhase("placing");
    setGame(null);
    const gameId = await placeBet({
      address,
      amountStroops: toStroops(betAmount),
      guess: mode === "low" || mode === "high" ? 0 : guess,
      betType: MODES[mode].id,
      commit,
      signTransaction: signWithNetworkCheck,
    });
    if (!gameId) throw new Error("The contract did not return a game id.");

    // The secret stays in memory only: it is spent by the reveal below, and
    // writing it to storage would leave the preimage readable on disk.
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify([...new Set([gameId, ...readHistory()])].slice(0, 5)),
    );

    setPhase("revealing");
    await revealPlayer({
      address,
      gameId,
      secret,
      signTransaction: signWithNetworkCheck,
    });
    let next = await refreshGame(gameId);
    if (wait) {
      for (let i = 0; i < 60; i += 1) {
        if (next?.status === "Settled" || next?.status === "Refunded") break;
        await new Promise((resolve) => setTimeout(resolve, 5000));
        next = await refreshGame(gameId);
      }
      if (next?.status === "Settled" || next?.status === "Refunded") {
        setSettled((prev) =>
          [next, ...prev.filter((item) => item.id !== next.id)].slice(0, 5),
        );
        if (soundRef.current && next.status === "Settled") {
          if (next.payout > 0) playWin();
          else playLose();
        }
      }
    }
    setGame(next);
    setPhase(
      next?.status === "Settled" || next?.status === "Refunded" ? "idle" : "waiting",
    );
    return next;
  };

  const handleRoll = async () => {
    if (!selectionValid || !address || isRolling || isAuto) return;
    const bet = validateBetAmount(betAmount);
    if (!bet.ok) {
      setError(bet.error);
      return;
    }
    setError("");
    setCopied(false);
    try {
      await placeSingle();
    } catch (e) {
      setPhase("idle");
      setError(e?.message || "The transaction was rejected.");
    }
  };

  const handleAutoRoll = async () => {
    if (!selectionValid || !address || isRolling || isAuto) return;
    const bet = validateBetAmount(betAmount);
    if (!bet.ok) {
      setError(bet.error);
      return;
    }
    setError("");
    autoRef.current = true;
    setAutoLeft(autoRounds);
    try {
      for (let i = 0; i < autoRounds; i += 1) {
        if (!autoRef.current) break;
        setAutoLeft(autoRounds - i);
        await placeSingle({ wait: true });
      }
    } catch (e) {
      setPhase("idle");
      setError(e?.message || "The transaction was rejected.");
    } finally {
      autoRef.current = false;
      setAutoLeft(0);
      setPhase("idle");
    }
  };

  const stopAuto = () => {
    autoRef.current = false;
  };

  const handleRefund = async () => {
    if (!game || !address) return;
    setError("");
    try {
      await refund({
        address,
        gameId: game.id,
        signTransaction: signWithNetworkCheck,
      });
      const next = await refreshGame(game.id);
      setSettled((prev) =>
        [next, ...prev.filter((item) => item.id !== next.id)].slice(0, 5),
      );
      setPhase("idle");
    } catch (e) {
      setError(e?.message || "The refund was rejected.");
    }
  };

  const handleDiceKeyDown = (event, values, refs) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const currentIndex = guess ? values.indexOf(guess) : 0;
    let next;
    if (step) {
      next = (currentIndex + step + values.length) % values.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = values.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    setGuess(values[next]);
    refs.current[next]?.focus();
  };

  const result =
    game && (game.status === "Settled" || game.status === "Refunded")
      ? {
          id: game.id,
          roll: game.roll,
          rollTwo: game.rollTwo ?? 0,
          betType: game.betType ?? 0,
          won: game.payout > 0,
          payout: fromStroops(game.payout),
        }
      : null;

  const stats = settled.reduce(
    (total, item) => {
      const wagered = fromStroops(item.betAmount ?? 0);
      const won = item.payout > 0;
      return {
        wagered: total.wagered + wagered,
        profit: total.profit + (won ? fromStroops(item.payout) - wagered : -wagered),
        wins: total.wins + (won ? 1 : 0),
      };
    },
    { wagered: 0, profit: 0, wins: 0 },
  );

  // Exact-mode win streak from the most recent settled games in this browser.
  const streak = (() => {
    const ordered = [...settled].sort((a, b) => b.id - a.id);
    let count = 0;
    for (const item of ordered) {
      if ((item.betType ?? 0) !== 0 || item.status !== "Settled") continue;
      if (item.payout > 0) count += 1;
      else break;
    }
    return count;
  })();

  const feedItems = (() => {
    const localIds = new Set(settled.map((item) => item.id));
    const merged = [...settled, ...liveGames.filter((item) => !localIds.has(item.id))];
    return merged.filter(Boolean).slice(0, 8);
  })();

  const waitingForHouse = game?.status === "WaitingForHouseReveal";
  const refundInfo = waitingForHouse ? refundStatus(game) : null;
  const canPlay = Boolean(
    address && selectionValid && houseCommit && !isRolling && !isAuto,
  );

  const shareText = result
    ? `🎲 TrueRoll on Stellar testnet — Game #${result.id}: ${
        result.betType === 3
          ? `rolled ${result.roll} + ${result.rollTwo} = ${result.roll + result.rollTwo}`
          : `rolled a ${result.roll}`
      }. ${result.won ? `Won ${formatXlm(result.payout)} XLM!` : "Trying again."} Play: https://ayinkxlab.github.io/trueroll-orbit/`
    : "";

  const handleShare = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: "TrueRoll", text: shareText });
      } else {
        await navigator.clipboard.writeText(shareText);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden bg-canvas text-white font-sans selection:bg-primary/30">
      <div className="nebula" />
      <div className="aurora top-[-20%] left-[-10%] opacity-20" />
      <div className="aurora bottom-[-20%] right-[-10%] opacity-20" />

      {/* Modern Top Nav */}
      <nav className="w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 flex justify-between items-center gap-3 relative z-20">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          className="flex items-center gap-2 sm:gap-4 min-w-0"
        >
          <div className="w-10 h-10 sm:w-12 sm:h-12 shrink-0 bg-white rounded-2xl flex items-center justify-center shadow-[0_0_30px_rgba(255,255,255,0.2)]">
            <Dices className="text-black w-6 h-6 sm:w-7 sm:h-7" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-black tracking-tighter leading-none">
              TRUEROLL
            </h1>
            <span className="hidden sm:block text-[10px] text-secondary font-black uppercase tracking-[0.3em]">
              Stellar Testnet
            </span>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          className="flex items-center gap-3 sm:gap-6 shrink-0"
        >
          <button
            type="button"
            onClick={() => setSoundOn((v) => !v)}
            aria-label={soundOn ? "Mute sound" : "Enable sound"}
            className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center hover:border-white/25 transition-colors"
          >
            {soundOn ? (
              <Volume2 className="w-4 h-4 text-secondary" />
            ) : (
              <VolumeX className="w-4 h-4 text-muted" />
            )}
          </button>
          <a
            href={`${EXPLORER}${CONTRACT_ID}`}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:flex items-center gap-3 px-4 py-2 bg-white/5 rounded-full border border-white/5 hover:border-white/20 transition-colors"
          >
            <Activity className="w-4 h-4 text-secondary" />
            <span className="text-[10px] font-black text-secondary uppercase tracking-widest">
              {CONTRACT_ID ? shortAddress(CONTRACT_ID) : "No contract configured"}
            </span>
            <ExternalLink className="w-3 h-3 text-muted" />
          </a>
          <WalletButton address={address} onConnect={setAddress} />
        </motion.div>
      </nav>

      {/* Main Content Area */}
      <main className="w-full max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 mt-6 pb-20 relative z-10">
        {/* Left Column: Game Control */}
        <div className="lg:col-span-8 space-y-8">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="stage p-8 sm:p-12 flex flex-col items-center"
          >
            <div className="w-full flex justify-between items-start mb-10">
              <div>
                <h2 className="text-4xl md:text-5xl font-black mb-2 tracking-tighter">
                  Predict & Roll
                </h2>
                <p className="text-muted text-base md:text-lg font-medium">
                  {MODES[mode].hint}
                </p>
                {!selectionValid && (
                  <p className="text-secondary text-sm font-medium mt-2 animate-pulse">
                    {mode === "sum"
                      ? "↓ Pick a sum from 2 to 12 to continue"
                      : "↓ Select a number below to continue"}
                  </p>
                )}
              </div>
              <div className="hidden md:flex gap-3">
                <div
                  className="w-12 h-12 rounded-2xl bg-white/5 flex items-center justify-center border border-white/10 hover:border-white/20 transition-all cursor-help group"
                  title="Each die = 4 bytes of XOR(player secret, house secret), mod 6 + 1. Both secrets are committed before the roll."
                >
                  <ShieldCheck className="w-6 h-6 text-secondary group-hover:scale-110 transition-transform" />
                </div>
              </div>
            </div>

            {/* Game mode tabs */}
            <div className="w-full max-w-2xl grid grid-cols-2 sm:grid-cols-4 gap-2 mb-10">
              {MODE_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={mode === key}
                  disabled={isRolling || isAuto}
                  onClick={() => chooseMode(key)}
                  className={`px-3 py-3 rounded-xl text-xs font-black uppercase tracking-wider border transition-all focus-visible ${
                    mode === key
                      ? "bg-white text-black border-white"
                      : "bg-white/5 border-white/5 text-muted hover:border-white/20 hover:text-white"
                  }`}
                >
                  {MODES[key].label}
                </button>
              ))}
            </div>

            {/* Real dice stage */}
            <div className="relative mb-16 flex items-center justify-center">
              <DiceRoller
                rolling={isRolling || (waitingForHouse && phase === "waiting" && !result)}
                roll={result?.roll ?? 0}
                rollTwo={
                  mode === "sum" || result?.betType === 3 ? (result?.rollTwo ?? 0) : 0
                }
                isSum={mode === "sum" || result?.betType === 3}
                won={Boolean(result?.won)}
                settled={Boolean(result)}
              />
              {waitingForHouse && (
                <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-[9px] font-black uppercase tracking-widest text-secondary animate-pulse">
                  House reveal pending…
                </span>
              )}
              {result && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.6, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  className="absolute -top-6 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest bg-white text-black whitespace-nowrap"
                >
                  {game.status === "Refunded"
                    ? "Refunded"
                    : result.won
                      ? `Winner! +${formatXlm(result.payout)} XLM`
                      : "Try again"}
                </motion.div>
              )}
            </div>

            {/* Selection Grid */}
            {mode === "exact" && (
              <div
                className="dice-grid mb-10"
                role="radiogroup"
                aria-label="Pick a number from 1 to 6"
                onKeyDown={(e) => handleDiceKeyDown(e, DICE, diceRefs)}
              >
                {DICE.map((num, index) => (
                  <button
                    key={num}
                    ref={(node) => {
                      diceRefs.current[index] = node;
                    }}
                    type="button"
                    role="radio"
                    onClick={() => setGuess(num)}
                    disabled={isRolling || isAuto}
                    tabIndex={guess === num || (!guess && num === 1) ? 0 : -1}
                    className={`dice-option ${guess === num ? "selected" : ""} focus-visible`}
                    aria-label={`Select number ${num}`}
                    aria-checked={guess === num}
                  >
                    {num}
                  </button>
                ))}
              </div>
            )}

            {mode === "sum" && (
              <div
                className="flex flex-wrap justify-center gap-2 mb-10 max-w-xl"
                role="radiogroup"
                aria-label="Pick a sum from 2 to 12"
                onKeyDown={(e) => handleDiceKeyDown(e, SUMS, diceRefs)}
              >
                {SUMS.map((num, index) => {
                  const active = guess === num;
                  return (
                    <button
                      key={num}
                      ref={(node) => {
                        diceRefs.current[index] = node;
                      }}
                      type="button"
                      role="radio"
                      onClick={() => setGuess(num)}
                      disabled={isRolling || isAuto}
                      tabIndex={active || (!guess && num === 2) ? 0 : -1}
                      aria-label={`Select sum ${num}`}
                      aria-checked={active}
                      className={`w-14 h-16 rounded-2xl border text-sm font-black flex flex-col items-center justify-center transition-all focus-visible ${
                        active
                          ? "bg-white text-black border-white"
                          : "bg-white/5 border-white/10 text-white/80 hover:border-white/30"
                      }`}
                    >
                      {num}
                      <span
                        className={`text-[9px] font-bold ${active ? "text-black/60" : "text-muted"}`}
                      >
                        {payoutMultiplier("sum", num)}x
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {(mode === "low" || mode === "high") && (
              <p className="text-secondary text-sm font-medium mb-10 text-center">
                {mode === "low"
                  ? "Betting the die rolls 1–3"
                  : "Betting the die rolls 4–6"}{" "}
                • <span className="text-white font-bold">1.9× payout</span>
              </p>
            )}

            {mode === "exact" && guess && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="text-center mb-8"
              >
                <p className="text-secondary text-sm font-medium">
                  You selected <span className="text-white font-bold">{guess}</span> •
                  Ready to play!
                </p>
              </motion.div>
            )}

            {/* Betting Controls */}
            <div className="w-full max-w-xl space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                <div className="metric">
                  <div className="text-[10px] font-black text-muted uppercase tracking-widest mb-3">
                    Bet Amount
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <span className="text-3xl md:text-4xl font-black tracking-tighter">
                      {betAmount}{" "}
                      <span className="text-sm font-bold text-muted">XLM</span>
                    </span>
                    <div className="flex gap-2">
                      {[10, 25, 50, 100].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setBetAmount(v)}
                          className={`px-3 py-1.5 rounded-lg text-[10px] font-black border transition-all focus-visible ${
                            betAmount === v
                              ? "bg-white text-black border-white"
                              : "bg-white/5 border-white/5 text-muted hover:border-white/20 hover:bg-white/10"
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="metric">
                  <div className="text-[10px] font-black text-muted uppercase tracking-widest mb-3">
                    Potential Payout
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl md:text-4xl font-black text-primary tracking-tighter">
                      {formatXlm(potential)}
                    </span>
                    <span className="text-sm font-bold text-muted">XLM</span>
                  </div>
                  <div className="text-[10px] text-secondary font-medium mt-1">
                    {multiplier}x multiplier
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRoll}
                disabled={!canPlay}
                className="cta-button w-full focus-visible text-base md:text-lg disabled:opacity-50"
              >
                {phase === "placing" ? (
                  <>
                    <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                    ESCROWING YOUR BET...
                  </>
                ) : phase === "revealing" ? (
                  <>
                    <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                    REVEALING YOUR SECRET...
                  </>
                ) : waitingForHouse ? (
                  <>
                    <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin" />
                    WAITING FOR HOUSE REVEAL
                  </>
                ) : address ? (
                  selectionValid ? (
                    houseCommitStatus === "loading" ? (
                      "CHECKING THE HOUSE COMMITMENT…"
                    ) : houseCommit ? (
                      `ROLL FOR ${formatXlm(potential)} XLM`
                    ) : (
                      "HOUSE IS NOT COMMITTED YET"
                    )
                  ) : (
                    "SELECT A NUMBER FIRST"
                  )
                ) : (
                  "CONNECT WALLET TO PLAY"
                )}
                {!isRolling && canPlay && <ArrowRight className="w-5 h-5" />}
              </button>

              {/* Auto-roll mode */}
              <div className="flex flex-wrap items-center justify-center gap-2 text-[10px] font-bold text-muted">
                <span className="uppercase tracking-widest">Auto roll</span>
                {[2, 3, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={isAuto}
                    onClick={() => setAutoRounds(n)}
                    className={`px-2.5 py-1 rounded-md border ${
                      autoRounds === n
                        ? "bg-white/15 text-white border-white/30"
                        : "bg-white/5 border-white/5 hover:border-white/20"
                    }`}
                  >
                    ×{n}
                  </button>
                ))}
                {isAuto ? (
                  <button
                    type="button"
                    onClick={stopAuto}
                    className="ml-1 px-3 py-1 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/30 uppercase tracking-widest"
                  >
                    Stop ({autoLeft} left)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleAutoRoll}
                    disabled={!canPlay}
                    className="ml-1 px-3 py-1 rounded-md bg-secondary/15 text-secondary border border-secondary/30 uppercase tracking-widest disabled:opacity-40"
                  >
                    Run auto roll
                  </button>
                )}
              </div>

              {error && (
                <p role="alert" className="text-center text-xs font-bold text-rose-400">
                  {error}
                </p>
              )}

              {/* Screen readers hear the result; the dice card is visual only. */}
              <p className="sr-only" role="status" aria-live="polite">
                {describeGame(game)}
              </p>

              {result && (
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleShare}
                    className="flex items-center gap-2 px-4 py-2 rounded-full bg-white/5 border border-white/10 text-[10px] font-black uppercase tracking-widest hover:border-white/30 transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    {copied ? "Copied!" : "Share result"}
                  </button>
                </div>
              )}

              {waitingForHouse && (
                <div className="text-center space-y-2">
                  <p className="text-[10px] text-muted font-medium">
                    Your secret is on chain and the house secret was committed before you
                    bet. The house bot settles games on a schedule; you can reclaim the
                    bet once 24 hours have passed.
                  </p>
                  {refundInfo.eligible ? (
                    <button
                      type="button"
                      onClick={handleRefund}
                      className="text-[10px] font-black uppercase tracking-widest text-secondary hover:underline"
                    >
                      Claim refund
                    </button>
                  ) : (
                    <p className="text-[10px] font-bold text-muted">
                      Refund available in {formatRefundWait(refundInfo.remainingMs)}
                    </p>
                  )}
                </div>
              )}

              {address && selectionValid && !waitingForHouse && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="text-center text-[10px] text-muted font-medium"
                >
                  Commit-reveal on Soroban • Escrow held by the contract •{" "}
                  {formatXlm(multiplier)}x payout
                </motion.div>
              )}
            </div>
          </motion.div>
        </div>

        {/* Right Column: Performance, Jackpot, Leaderboard & Feed */}
        <div className="lg:col-span-4 space-y-6">
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="metric"
          >
            <div className="flex justify-between items-center mb-6">
              <span className="text-xs font-black text-muted uppercase tracking-[0.2em]">
                Live Profit
              </span>
              <TrendingUp className="w-4 h-4 text-secondary" />
            </div>
            <div className="flex items-baseline gap-3">
              <span
                className={`text-5xl font-black tracking-tighter ${stats.profit >= 0 ? "text-white" : "text-rose-500"}`}
              >
                {stats.profit >= 0 ? "+" : ""}
                {stats.profit.toFixed(2)}
              </span>
              <span className="text-sm font-bold text-muted">XLM</span>
            </div>
            <p className="text-[10px] text-muted font-medium mt-2">
              {stats.wins} win{stats.wins === 1 ? "" : "s"} from {settled.length} settled
              game
              {settled.length === 1 ? "" : "s"} in this browser
            </p>
            {streak > 0 && (
              <p className="text-[10px] font-black text-amber-300 mt-2 uppercase tracking-widest">
                🔥 Exact win streak: {streak} — 3 in a row takes the jackpot
              </p>
            )}
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="metric"
          >
            <div className="flex justify-between items-center mb-2">
              <span className="text-xs font-black text-muted uppercase tracking-[0.2em]">
                Jackpot
              </span>
              <Sparkles className="w-4 h-4 text-amber-300" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black tracking-tighter text-amber-300">
                {Number(fromStroops(jackpot)).toFixed(2)}
              </span>
              <span className="text-xs font-bold text-muted">XLM</span>
            </div>
            <p className="text-[10px] text-muted font-medium mt-1">
              2% of every losing bet. Three exact wins in a row takes the pot.
            </p>
          </motion.div>

          {/* History Feed */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.1 }}
            className="stage p-8 flex-grow"
          >
            <div className="flex items-center justify-between mb-8">
              <div className="flex items-center gap-3">
                <History className="w-5 h-5 text-primary" />
                <h3 className="text-lg font-black tracking-tighter">ROLL FEED</h3>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-1.5 rounded-full bg-secondary animate-pulse" />
                <span className="text-[10px] font-black text-muted uppercase tracking-widest">
                  Live
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <AnimatePresence initial={false}>
                {feedItems.length === 0 ? (
                  <div className="text-center py-16 opacity-10">
                    <History className="w-16 h-16 mx-auto mb-4" />
                    <p className="text-sm font-black tracking-widest">
                      AWAITING ACTIVITY
                    </p>
                  </div>
                ) : (
                  feedItems.map((item) => {
                    const wagered = fromStroops(item.betAmount ?? 0);
                    const won = item.payout > 0;
                    const sum = (item.roll ?? 0) + (item.rollTwo ?? 0);
                    return (
                      <motion.div
                        key={item.id}
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        className="flex items-center justify-between p-4 rounded-2xl bg-white/2 border border-white/5 hover:bg-white/5 transition-all"
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg font-black ${won ? "bg-white text-black" : "bg-white/5 text-muted"}`}
                          >
                            {item.status === "Settled"
                              ? item.betType === 3
                                ? sum
                                : item.roll || "–"
                              : "…"}
                          </div>
                          <div>
                            <p className="text-[10px] font-black text-muted uppercase tracking-widest">
                              {modeLabel(item)} • #{item.id}
                            </p>
                            <p className="text-[10px] font-bold opacity-30 font-mono">
                              {shortAddress(item.player)} · {item.status}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p
                            className={`text-sm font-black ${won ? "text-secondary" : "text-muted"}`}
                          >
                            {won
                              ? `+${formatXlm(fromStroops(item.payout))} XLM`
                              : item.status === "Refunded"
                                ? "refunded"
                                : item.status === "Settled"
                                  ? `-${formatXlm(wagered)} XLM`
                                  : "…"}
                          </p>
                        </div>
                      </motion.div>
                    );
                  })
                )}
              </AnimatePresence>
            </div>
          </motion.div>

          {/* Leaderboard */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.15 }}
            className="stage p-8"
          >
            <div className="flex items-center gap-3 mb-5">
              <Trophy className="w-5 h-5 text-amber-300" />
              <h3 className="text-lg font-black tracking-tighter">TOP PLAYERS</h3>
            </div>
            {leaders.length === 0 ? (
              <p className="text-[10px] font-bold text-muted uppercase tracking-widest opacity-60">
                No settled games yet
              </p>
            ) : (
              <ol className="space-y-2">
                {leaders.slice(0, 5).map((row, index) => (
                  <li
                    key={row.player}
                    className="flex items-center justify-between text-[11px] font-bold"
                  >
                    <span className="flex items-center gap-2">
                      <span className="text-muted w-4">#{index + 1}</span>
                      <span className="font-mono text-white/70">
                        {shortAddress(row.player)}
                      </span>
                    </span>
                    <span
                      className={
                        row.profitStroops >= 0 ? "text-secondary" : "text-rose-400"
                      }
                    >
                      {row.profitStroops >= 0 ? "+" : ""}
                      {Number(fromStroops(row.profitStroops)).toFixed(2)} XLM
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </motion.div>

          {houseCommitStatus === "loading" && (
            <p className="flex items-center gap-2 text-[10px] font-bold text-muted">
              <span className="w-3 h-3 rounded-full border-2 border-current border-t-transparent animate-spin" />
              Checking the house commitment…
            </p>
          )}

          {houseCommitStatus === "missing" && (
            <p className="flex items-start gap-2 text-[10px] font-bold text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              The house has not committed a secret yet, so betting is paused.
            </p>
          )}
        </div>
      </main>

      <AgentPanel />

      <footer className="w-full max-w-7xl mx-auto px-4 sm:px-6 py-12 flex flex-col md:flex-row flex-wrap justify-between items-start md:items-center gap-4 md:gap-6 opacity-20 hover:opacity-50 transition-opacity">
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center gap-3 sm:gap-4 md:gap-8 text-[10px] font-black uppercase tracking-[0.2em]">
          <span>Soroban Engine</span>
          <span>Verified Contract</span>
          <span>Open Protocol</span>
        </div>
        <p className="text-[10px] font-black uppercase tracking-[0.2em]">
          TRUEROLL © 2026
        </p>
      </footer>
    </div>
  );
};

export default App;
