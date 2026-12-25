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
import ArcadeStage from "./components/ArcadeStage";
import Sidebar from "./components/Sidebar";
import { PAGE_IDS } from "./lib/routes";
import StatsBar from "./components/StatsBar";
import DailyChallenge from "./components/DailyChallenge";
import FairnessPanel from "./components/FairnessPanel";
import DailyDraw from "./components/DailyDraw";
import WalletPage from "./components/WalletPage";
import Toasts from "./components/Toasts";
import { downloadShareCard } from "./lib/shareCard";
import { isUsdcGame } from "./lib/contract";
import { demoGame } from "./lib/demo";
import {
  BET_TYPE_MODES,
  COIN_SIDES,
  CRASH_TARGETS,
  MODES,
  MODE_KEYS,
  RPS_MOVES,
  ROULETTE_OUTSIDE,
  ROULETTE_RED,
  WAR_SIDES,
  describeGame,
  describeOutcome,
  formatRefundWait,
  isUpToMode,
  packMinePicks,
  payoutMultiplier,
  refundStatus,
  validateBetAmount,
} from "./lib/bet";
import { API_URL } from "./lib/api";
import { playLose, playRoll, playWin } from "./lib/sound";
import {
  CONTRACT_ID,
  NETWORK_PASSPHRASE,
  USDC_TOKEN_ID,
  XLM_TOKEN_ID,
  fromStroops,
  getGame,
  getHouseCommit,
  getStreak,
  placeBetReveal,
  randomSecret,
  refund,
  toStroops,
} from "./lib/contract";
import { checkWalletNetwork } from "./lib/wallet-network";

const HISTORY_KEY = "trueroll:games";
const EXPLORER = "https://stellar.expert/explorer/testnet/contract/";
const DICE = [1, 2, 3, 4, 5, 6];
const SUMS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const NO_GUESS_MODES = ["low", "high", "plinko", "wheel"];
const MODE_EMOJI = {
  exact: "🎯",
  low: "🔻",
  high: "🔺",
  sum: "🎲",
  coin: "🪙",
  war: "🃏",
  rps: "✊",
  plinko: "🟡",
  wheel: "🎡",
  crash: "🚀",
  mines: "💎",
  roulette: "🎰",
  lotto: "🎱",
};

const MODE_TILE_LABELS = {
  exact: "Exact",
  low: "Low",
  high: "High",
  sum: "2 Dice",
  coin: "Coin Flip",
  war: "Hi / Lo",
  rps: "RPS",
  plinko: "Plinko",
  wheel: "Wheel",
  crash: "Crash",
  mines: "Mines",
  roulette: "Roulette",
  lotto: "Lucky 100",
};

const MODE_TAGLINES = {
  exact: "Call the exact roll — 5× payout",
  low: "Die lands 1–3 — 1.9× payout",
  high: "Die lands 4–6 — 1.9× payout",
  sum: "Two dice, any total from 2 to 12 — up to 34×",
  coin: "Call heads or tails — 2× payout",
  war: "Beat the house card — 2× payout, ties refund",
  rps: "Rock, paper, scissors vs the house — 2.9×",
  plinko: "Drop through 8 pegs into 9 bins — up to 13×",
  wheel: "Spin the 12-segment wheel — up to 3×",
  crash: "Pick a multiplier and cash out before the crash",
  mines: "Pick 3 safe tiles on a 5×5 board — 1.9×",
  roulette: "Pick a number or an outside bet — up to 36×",
  lotto: "Match the lucky number from 0 to 99 — 90×",
};

const defaultGuessFor = (key) => {
  if (key === "exact") return 1;
  if (key === "sum") return 7;
  if (key === "crash") return 20;
  if (key === "mines") return packMinePicks([0, 1, 2]);
  return 0;
};

const parseRoute = () => {
  const hash = window.location.hash.replace(/^#\/?/, "").split("?")[0];
  return PAGE_IDS.includes(hash) ? hash : "play";
};

const FEED_ICONS = {
  4: "🪙",
  5: "🃏",
  6: "✌️",
  7: "🟡",
  8: "🎡",
  9: "🚀",
  10: "💣",
  11: "🎱",
  12: "🎯",
  13: "🎱",
};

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
  const key = BET_TYPE_MODES[item.betType ?? 0] ?? "exact";
  if (key === "exact") return `GUESS ${item.playerGuess}`;
  if (key === "sum") return `SUM ${item.playerGuess}`;
  if (key === "coin") return `COIN ${COIN_SIDES[item.playerGuess] ?? ""}`;
  if (key === "war") return `WAR ${WAR_SIDES[item.playerGuess] ?? ""}`;
  if (key === "rps") return `RPS ${RPS_MOVES[item.playerGuess] ?? ""}`;
  if (key === "crash") return `CRASH ${(item.playerGuess / 10).toFixed(1)}×`;
  if (key === "lotto") return `LUCKY ${item.roll} HIT${item.roll === 1 ? "" : "S"}`;
  if (key === "roulette") {
    if (item.playerGuess <= 36) return `ROULETTE ${item.playerGuess}`;
    return `ROULETTE ${ROULETTE_OUTSIDE.find((o) => o.value === item.playerGuess)?.label ?? ""}`.toUpperCase();
  }
  return (MODES[key]?.label ?? "GAME").toUpperCase();
};

const selectionPrompt = (mode, mineCount) => {
  switch (mode) {
    case "sum":
      return "↓ Pick a sum from 2 to 12 to continue";
    case "exact":
      return "↓ Select a number below to continue";
    case "coin":
      return "↓ Call Heads or Tails to continue";
    case "war":
      return "↓ Pick Higher or Lower to continue";
    case "rps":
      return "↓ Pick Rock, Paper or Scissors to continue";
    case "crash":
      return "↓ Pick a cash-out target to continue";
    case "mines":
      return `↓ Pick 3 tiles (${mineCount}/3 selected)`;
    case "lotto":
      return "↓ Pick 1 to 5 numbers from 0 to 99 to continue";
    case "roulette":
      return "↓ Pick a roulette number or an outside bet to continue";
    default:
      return "";
  }
};

const App = () => {
  const [address, setAddress] = useState(null);
  const [betAmount, setBetAmount] = useState(25);
  const [mode, setMode] = useState("exact");
  const [guess, setGuess] = useState(null);
  const [minePicks, setMinePicks] = useState([]);
  const [luckyPicks, setLuckyPicks] = useState([]);
  const [luckyInput, setLuckyInput] = useState("");
  const [phase, setPhase] = useState("idle");
  const [error, setError] = useState("");
  const [game, setGame] = useState(null);
  const [houseCommit, setHouseCommit] = useState(null);
  const [houseCommitStatus, setHouseCommitStatus] = useState("loading");
  const [settled, setSettled] = useState([]);
  const [liveGames, setLiveGames] = useState([]);
  const [leaders, setLeaders] = useState([]);
  // Separate on-chain jackpots per table (the contract keys them by bet token).
  const [jackpots, setJackpots] = useState({ xlm: 0, usdc: 0 });
  const [soundOn, setSoundOn] = useState(true);
  const [autoRounds, setAutoRounds] = useState(3);
  const [autoLeft, setAutoLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [demoMode, setDemoMode] = useState(false);
  const [token, setToken] = useState("xlm");
  const [feedFilter, setFeedFilter] = useState("all");
  const [route, setRoute] = useState(parseRoute);
  const toastIdRef = useRef(0);
  const diceRefs = useRef([]);
  const autoRef = useRef(false);

  const isRolling = phase === "placing" || phase === "revealing";
  const isAuto = autoLeft > 0;
  const isUsdcTable = token === "usdc";
  const activeSymbol = isUsdcTable ? "USDC" : "XLM";
  const notify = useCallback((message, kind = "info") => {
    toastIdRef.current += 1;
    const id = toastIdRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((item) => item.id !== id)), 4500);
  }, []);
  const soundRef = useRef(soundOn);
  useEffect(() => {
    soundRef.current = soundOn;
  }, [soundOn]);

  useEffect(() => {
    const onHash = () => {
      setRoute(parseRoute());
      try {
        window.scrollTo({ top: 0 });
      } catch {
        /* jsdom */
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((page) => {
    window.location.hash = `#/${page}`;
    setRoute(page);
  }, []);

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

  // Live feed, leaderboard and jackpot from the public API. The leaderboard is
  // requested for the active table only so XLM and USDC are never mixed.
  useEffect(() => {
    let active = true;
    const loadFeed = async () => {
      try {
        const res = await fetch(`${API_URL}/api/history?limit=25`);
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
          fetch(`${API_URL}/api/leaderboard?token=${token}`),
          fetch(`${API_URL}/api/house`),
        ]);
        if (lbRes.ok) {
          const lb = await lbRes.json();
          if (active) setLeaders(Array.isArray(lb.leaders) ? lb.leaders : []);
        }
        if (houseRes.ok) {
          const house = await houseRes.json();
          if (active && house.jackpots && typeof house.jackpots === "object") {
            setJackpots({
              xlm: Number(house.jackpots.xlm) || 0,
              usdc: Number(house.jackpots.usdc) || 0,
            });
          } else if (active && Number.isFinite(house.jackpotStroops)) {
            setJackpots({ xlm: house.jackpotStroops, usdc: 0 });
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
  }, [token]);

  // Poll the contract while the house reveal is outstanding. The Worker
  // settles just this game with its house key, so ask immediately and read the
  // chain every second until the game is final.
  const waitingGameId = phase === "waiting" ? (game?.id ?? null) : null;
  useEffect(() => {
    if (!waitingGameId) return undefined;
    let active = true;
    const requestSettle = () =>
      fetch(`${API_URL}/api/settle?gameId=${waitingGameId}`, { method: "POST" }).catch(
        () => {},
      );
    requestSettle();
    let ticks = 0;
    const check = async () => {
      try {
        const next = await getGame(waitingGameId);
        if (!active || !next) return;
        setGame(next);
        if (next.status === "Settled" || next.status === "Refunded") {
          active = false;
          clearInterval(timer);
          setPhase("idle");
          setSettled((prev) =>
            [next, ...prev.filter((item) => item.id !== next.id)].slice(0, 5),
          );
          if (soundRef.current && next.status === "Settled") {
            if (next.payout > 0) playWin();
            else playLose();
          }
          const settledUnit = isUsdcGame(next) ? "USDC" : "XLM";
          notify(
            next.status === "Refunded"
              ? `Game #${next.id} refunded to your wallet.`
              : next.payout > 0
                ? `Game #${next.id} won +${formatXlm(fromStroops(next.payout))} ${settledUnit}!`
                : `Game #${next.id} settled — better luck next roll.`,
            next.payout > 0 ? "success" : "info",
          );
        }
      } catch {
        /* keep polling */
      }
    };
    const timer = setInterval(() => {
      ticks += 1;
      if (ticks % 5 === 0) requestSettle();
      check();
    }, 1000);
    const first = setTimeout(check, 400);
    return () => {
      active = false;
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [waitingGameId, notify]);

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
    if (isRolling || isAuto || phase === "waiting") return;
    setMode(next);
    // Drop the previous result so the stage shows the newly picked game at once.
    setGame(null);
    if (next === "lotto" && betAmount > 10) setBetAmount(10);
    setGuess(null);
    setMinePicks([]);
    setLuckyPicks([]);
    setLuckyInput("");
    setError("");
  };

  const chooseToken = (next) => {
    if (isRolling || isAuto || phase === "waiting" || next === token) return;
    setToken(next);
    // Results belong to one table; clear the stage so nothing carries across.
    setGame(null);
    setError("");
  };

  const addLuckyPick = () => {
    if (isRolling || isAuto) return;
    const value = Number.parseInt(luckyInput, 10);
    if (!Number.isInteger(value) || value < 0 || value > 99) return;
    if (luckyPicks.includes(value) || luckyPicks.length >= 5) return;
    setLuckyPicks((prev) => [...prev, value].sort((a, b) => a - b));
    setLuckyInput("");
    setError("");
  };

  const toggleLuckyPick = (value) => {
    if (isRolling || isAuto) return;
    setLuckyPicks((prev) =>
      prev.includes(value)
        ? prev.filter((item) => item !== value)
        : prev.length < 5
          ? [...prev, value].sort((a, b) => a - b)
          : prev,
    );
  };

  const toggleMinePick = (tile) => {
    if (isRolling || isAuto) return;
    setError("");
    setMinePicks((prev) => {
      if (prev.includes(tile)) return prev.filter((item) => item !== tile);
      return prev.length < 3 ? [...prev, tile] : prev;
    });
  };

  const selectionValid =
    NO_GUESS_MODES.includes(mode) ||
    (mode === "mines"
      ? minePicks.length === 3
      : mode === "lotto"
        ? luckyPicks.length >= 1 && luckyPicks.length <= 5
        : guess !== null);
  const effectiveGuess = (() => {
    if (NO_GUESS_MODES.includes(mode)) return 0;
    if (mode === "mines") return packMinePicks(minePicks);
    if (mode === "lotto") return luckyPicks.length;
    return guess ?? 0;
  })();
  const multiplier = payoutMultiplier(mode, effectiveGuess);
  const potential = betAmount * multiplier;

  const placeSingle = async ({ wait = false } = {}) => {
    if (demoMode) {
      if (soundRef.current) playRoll();
      setPhase("placing");
      setGame(null);
      await new Promise((resolve) => setTimeout(resolve, 700));
      setPhase("revealing");
      await new Promise((resolve) => setTimeout(resolve, 1600));
      const next = demoGame({
        betType: MODES[mode].id,
        guess: effectiveGuess,
        betAmount: toStroops(betAmount),
        picks: mode === "lotto" ? luckyPicks : [],
      });
      setGame(next);
      setPhase("idle");
      setSettled((prev) =>
        [next, ...prev.filter((item) => item.id !== next.id)].slice(0, 5),
      );
      if (soundRef.current) {
        if (next.payout > next.betAmount) playWin();
        else playLose();
      }
      if (next.payout > next.betAmount) {
        notify(
          `Demo win! +${formatXlm(fromStroops(next.payout))} ${activeSymbol} (simulated)`,
          "success",
        );
      }
      void wait;
      return next;
    }
    const secret = randomSecret();
    if (soundRef.current) playRoll();
    setPhase("placing");
    setGame(null);
    // One signature: the contract commits and reveals the player secret in a
    // single call, then the Worker reveals the house secret to settle.
    const gameId = await placeBetReveal({
      address,
      amountStroops: toStroops(betAmount),
      guess: effectiveGuess,
      betType: MODES[mode].id,
      picks: mode === "lotto" ? luckyPicks : [],
      secret,
      token,
      signTransaction: signWithNetworkCheck,
    });
    if (!gameId) throw new Error("The contract did not return a game id.");

    // The secret stays in memory only; the contract stores it for the reveal.
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify([...new Set([gameId, ...readHistory()])].slice(0, 5)),
    );

    // The bet is already on-chain. Ask the Worker to reveal the house secret
    // right away while we read the game so the UI knows its createdAt/refund clock.
    const settle = () =>
      fetch(`${API_URL}/api/settle?gameId=${gameId}`, { method: "POST" }).catch(() => {});
    settle();
    let next = await refreshGame(gameId);
    setGame(next);
    setPhase(
      wait
        ? "revealing"
        : next?.status === "Settled" || next?.status === "Refunded"
          ? "idle"
          : "waiting",
    );
    if (!wait) return next;

    for (let i = 0; i < 90; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      next = await refreshGame(gameId);
      if (next?.status === "Settled" || next?.status === "Refunded") break;
      if (i % 3 === 0) settle();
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
    setGame(next);
    setPhase(
      next?.status === "Settled" || next?.status === "Refunded" ? "idle" : "waiting",
    );
    return next;
  };

  const handleRoll = async () => {
    if (!selectionValid || (!address && !demoMode) || isRolling || isAuto) return;
    const bet = validateBetAmount(betAmount);
    if (!bet.ok) {
      setError(bet.error);
      return;
    }
    if (mode === "lotto" && betAmount > 10) {
      const message = `Lucky 100 allows a maximum bet of 10 ${activeSymbol}.`;
      setError(message);
      notify(message, "error");
      return;
    }
    setError("");
    setCopied(false);
    try {
      await placeSingle();
    } catch (e) {
      setPhase("idle");
      const message = e?.message || "The transaction was rejected.";
      setError(message);
      notify(message, "error");
    }
  };

  const handleAutoRoll = async () => {
    if (!selectionValid || (!address && !demoMode) || isRolling || isAuto) return;
    const bet = validateBetAmount(betAmount);
    if (!bet.ok) {
      setError(bet.error);
      return;
    }
    if (mode === "lotto" && betAmount > 10) {
      const message = `Lucky 100 allows a maximum bet of 10 ${activeSymbol}.`;
      setError(message);
      notify(message, "error");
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
          playerGuess: game.playerGuess ?? 0,
          picks: game.picks ?? [],
          draws: game.draws ?? [],
          betAmount: game.betAmount ?? 0,
          won: game.payout > 0,
          payout: fromStroops(game.payout),
          token: game.token ?? "",
        }
      : null;
  const resultSymbol = result ? (isUsdcGame(result) ? "USDC" : "XLM") : activeSymbol;
  const tokenSettled = settled.filter((item) => isUsdcGame(item) === isUsdcTable);
  const stageMode = result
    ? (BET_TYPE_MODES[result.betType] ?? "exact")
    : game && BET_TYPE_MODES[game.betType]
      ? BET_TYPE_MODES[game.betType]
      : mode;
  const isDiceStage = MODES[stageMode]?.group === "dice";
  // Never animate before the bet is paid and on-chain: "placing" covers the
  // wallet prompt and submission, so rolling starts only once it resolves.
  const stageRolling =
    phase === "revealing" ||
    (game?.status === "WaitingForHouseReveal" && phase === "waiting" && !result);

  const activeStats = tokenSettled.reduce(
    (total, item) => {
      const wagered = fromStroops(item.betAmount ?? 0);
      const won = item.payout > 0;
      return {
        wagered: total.wagered + wagered,
        profit: total.profit + (won ? fromStroops(item.payout) - wagered : -wagered),
        wins: total.wins + (won ? 1 : 0),
        count: total.count + 1,
      };
    },
    { wagered: 0, profit: 0, wins: 0, count: 0 },
  );

  // On-chain win streak is tracked per table (keyed by the bet token).
  const [onChainStreaks, setOnChainStreaks] = useState({ xlm: 0, usdc: 0 });
  useEffect(() => {
    if (!address) return undefined;
    let active = true;
    const table = token;
    const load = () =>
      getStreak(address, table === "usdc" ? USDC_TOKEN_ID : XLM_TOKEN_ID)
        .then((value) => {
          if (!active) return;
          const next = Number(value) || 0;
          setOnChainStreaks((prev) =>
            prev[table] === next ? prev : { ...prev, [table]: next },
          );
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [address, phase, settled.length, token]);
  const onChainStreak = onChainStreaks[token] ?? 0;
  // Fall back to local history only while the chain read is loading.
  const localStreak = (() => {
    const ordered = [...tokenSettled].sort((a, b) => b.id - a.id);
    let count = 0;
    for (const item of ordered) {
      if (item.status !== "Settled") continue;
      if (item.payout > item.betAmount) count += 1;
      else if (item.payout < item.betAmount) break;
    }
    return count;
  })();
  const streak = address ? Math.max(onChainStreak, localStreak) : 0;
  const jackpot = isUsdcTable ? jackpots.usdc : jackpots.xlm;

  const feedItems = (() => {
    const onTable = (item) => Boolean(item) && isUsdcGame(item) === isUsdcTable;
    let items;
    if (feedFilter === "mine") items = tokenSettled;
    else {
      const localIds = new Set(tokenSettled.map((item) => item.id));
      items = [
        ...tokenSettled,
        ...liveGames.filter((item) => onTable(item) && !localIds.has(item.id)),
      ];
    }
    return items.filter(Boolean).slice(0, 8);
  })();

  const waitingForHouse = game?.status === "WaitingForHouseReveal";
  const refundInfo = waitingForHouse ? refundStatus(game) : null;
  const canPlay = Boolean(
    (demoMode || (address && houseCommit)) && selectionValid && !isRolling && !isAuto,
  );

  const shareText = result
    ? `🎲 TrueRoll on Stellar testnet — Game #${result.id}: ${describeOutcome(result)}. ${
        result.won ? `Won ${formatXlm(result.payout)} ${resultSymbol}!` : "Trying again."
      } Play: https://ayinkxlab.github.io/trueroll-orbit/`
    : "";

  const handleShare = async () => {
    try {
      if (result) {
        downloadShareCard({
          title: "Stellar Testnet",
          outcome: describeOutcome(result),
          won: result.won,
          payout: formatXlm(result.payout),
          gameId: result.id,
        });
      }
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

  const optionRow = (activeMode, target, options) => {
    if (activeMode !== target) return null;
    return (
      <div
        className="flex flex-wrap justify-center gap-3 mb-10"
        role="radiogroup"
        aria-label={`Pick a ${target} option`}
      >
        {options.map(({ label, value }) => {
          const active = guess === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={label}
              disabled={isRolling || isAuto}
              onClick={() => {
                setGuess(value);
                setError("");
              }}
              className={`min-w-[92px] px-4 py-3 rounded-xl border text-sm font-black transition-all focus-visible ${
                active
                  ? "bg-white text-black border-white"
                  : "bg-white/5 border-white/10 text-white/80 hover:border-white/30"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="min-h-screen relative overflow-hidden bg-canvas text-white font-sans selection:bg-primary/30">
      <div className="nebula" />
      <div className="aurora top-[-20%] left-[-10%] opacity-20" />
      <div className="aurora bottom-[-20%] right-[-10%] opacity-20" />

      <Sidebar address={address} route={route} onDisconnect={() => setAddress(null)} />

      {/* Modern Top Nav */}
      <nav className="app-topbar w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 flex justify-between items-center gap-3 relative z-20">
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          className="flex lg:hidden items-center gap-2 sm:gap-4 min-w-0"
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
          className="flex items-center gap-3 sm:gap-6 shrink-0 ml-auto"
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

      <div className="app-main w-full max-w-7xl mx-auto px-4 sm:px-6 relative z-10 mb-6">
        <StatsBar token={token} />
      </div>

      {route === "play" ? (
        <main
          id="page-play"
          className="app-main w-full max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 mt-6 pb-32 lg:pb-20 relative z-10"
        >
          {/* Left Column: Game Control */}
          <div className="lg:col-span-8 space-y-8">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="stage p-6 sm:p-8 flex flex-col items-center"
            >
              <div className="w-full flex justify-between items-start mb-6">
                <div>
                  <h2 className="text-3xl md:text-4xl font-black mb-1.5 tracking-tighter">
                    Predict & Roll
                  </h2>
                  <p className="text-muted text-sm md:text-base font-medium">
                    {MODES[mode].hint}
                  </p>
                  <p className="mt-2.5 max-w-2xl text-xs sm:text-[13px] text-white/70 leading-relaxed rounded-xl border border-primary/15 bg-primary/[0.04] px-3.5 py-2.5">
                    <span className="text-primary font-black uppercase tracking-widest text-[10px] mr-2">
                      How to play
                    </span>
                    {MODES[mode].how}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={demoMode}
                      onClick={() => {
                        setDemoMode((value) => !value);
                        setError("");
                      }}
                      disabled={isRolling || isAuto}
                      className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all ${
                        demoMode
                          ? "bg-primary text-[#071008] border-primary"
                          : "bg-white/5 border-white/10 text-muted hover:text-white"
                      }`}
                    >
                      {demoMode ? "Demo mode: ON" : "Try demo (no wallet)"}
                    </button>
                    {demoMode && (
                      <span className="text-[10px] font-bold text-amber-300">
                        Simulated locally — nothing is sent on-chain.
                      </span>
                    )}
                  </div>
                  {!selectionValid && selectionPrompt(mode, minePicks.length) && (
                    <p className="text-secondary text-sm font-medium mt-2 animate-pulse">
                      {selectionPrompt(mode, minePicks.length)}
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

              {/* Table switch: every control and stat below is scoped to this token */}
              <div className="w-full max-w-4xl mb-6 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-muted shrink-0">
                  Choose table
                </span>
                <div
                  className="grid grid-cols-2 gap-2 flex-1 max-w-md"
                  role="group"
                  aria-label="Play token"
                >
                  {[
                    ["xlm", "◎ XLM table", "Native XLM bets"],
                    ["usdc", "◈ USDC table", "Testnet USDC bets"],
                  ].map(([key, label, sub]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={token === key}
                      disabled={isRolling || isAuto || phase === "waiting"}
                      onClick={() => chooseToken(key)}
                      className={`token-option ${token === key ? "is-active" : ""}`}
                    >
                      <span className="token-option-title">{label}</span>
                      <span className="token-option-sub">{sub}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Game mode picker: dice first, then arcade */}
              <div id="modes" className="w-full max-w-4xl mb-8">
                <div className="flex items-center justify-between mb-2.5 px-0.5">
                  <p className="text-[10px] font-black uppercase tracking-[0.22em] text-muted">
                    13 games
                  </p>
                  <div className="flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
                    <span className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary" /> Dice
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-secondary" /> Arcade
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2">
                  {MODE_KEYS.map((key) => {
                    const active = mode === key;
                    const arcade = MODES[key].group === "arcade";
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={active}
                        disabled={isRolling || isAuto || phase === "waiting"}
                        onClick={() => chooseMode(key)}
                        title={`${MODES[key].group === "arcade" ? "Arcade" : "Dice"} · ${MODES[key].hint}`}
                        className={`mode-tile ${arcade ? "mode-tile-arcade" : "mode-tile-dice"} ${active ? "is-active" : ""}`}
                      >
                        <span className="mode-tile-icon" aria-hidden="true">
                          {MODE_EMOJI[key] ?? "🎲"}
                        </span>
                        <span className="mode-tile-label">
                          {MODE_TILE_LABELS[key] ?? MODES[key].label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Result stage */}
              <div className="relative mb-12 flex items-center justify-center w-full">
                {isDiceStage ? (
                  <DiceRoller
                    rolling={stageRolling}
                    roll={result?.roll ?? 0}
                    rollTwo={
                      stageMode === "sum" || result?.betType === 3
                        ? (result?.rollTwo ?? 0)
                        : 0
                    }
                    isSum={stageMode === "sum" || result?.betType === 3}
                    won={Boolean(result?.won)}
                    settled={Boolean(result)}
                  />
                ) : (
                  <ArcadeStage mode={stageMode} rolling={stageRolling} result={result} />
                )}
                {waitingForHouse && (
                  <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-[9px] font-black uppercase tracking-widest text-secondary animate-pulse">
                    House reveal pending…
                  </span>
                )}
                {phase === "placing" && !result && (
                  <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap text-[9px] font-black uppercase tracking-widest text-muted animate-pulse">
                    {demoMode ? "Simulating your bet…" : "Confirm in your wallet…"}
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
                        ? `Winner! +${formatXlm(result.payout)} ${resultSymbol}`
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

              {optionRow(
                mode,
                "coin",
                COIN_SIDES.map((label, value) => ({ label, value })),
              )}
              {optionRow(
                mode,
                "war",
                WAR_SIDES.map((label, value) => ({ label, value })),
              )}
              {optionRow(
                mode,
                "rps",
                RPS_MOVES.map((label, value) => ({
                  label: `${["✊", "✋", "✌️"][value]} ${label}`,
                  value,
                })),
              )}
              {optionRow(
                mode,
                "crash",
                CRASH_TARGETS.map(({ value, multiplier }) => ({
                  label: `${multiplier}×`,
                  value,
                })),
              )}

              {(mode === "plinko" || mode === "wheel") && (
                <p className="text-secondary text-sm font-medium mb-10 text-center">
                  {mode === "plinko"
                    ? "No pick needed — place your bet and the ball drops through 8 pegs"
                    : "No pick needed — place your bet and spin the 12-segment wheel"}{" "}
                  •{" "}
                  <span className="text-white font-bold">
                    up to {payoutMultiplier(mode)}× payout
                  </span>
                </p>
              )}

              {mode === "mines" && (
                <div className="w-full max-w-sm mb-10">
                  <div
                    className="grid grid-cols-5 gap-2"
                    role="group"
                    aria-label="Pick 3 tiles"
                  >
                    {Array.from({ length: 25 }, (_, tile) => {
                      const picked = minePicks.includes(tile);
                      const order = minePicks.indexOf(tile);
                      return (
                        <button
                          key={tile}
                          type="button"
                          aria-label={`Tile ${tile + 1}`}
                          aria-pressed={picked}
                          disabled={isRolling || isAuto}
                          onClick={() => toggleMinePick(tile)}
                          className={`aspect-square rounded-xl border text-sm font-black transition-all focus-visible ${
                            picked
                              ? "bg-white text-black border-white"
                              : "bg-white/5 border-white/10 text-white/70 hover:border-white/30"
                          }`}
                        >
                          {picked ? `💎 ${order + 1}` : tile + 1}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-center text-[10px] font-bold uppercase tracking-widest text-muted mt-3">
                    {minePicks.length}/3 tiles picked • 5 mines on the board
                  </p>
                </div>
              )}

              {mode === "lotto" && (
                <div className="w-full max-w-xl mb-10 space-y-4">
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={99}
                      value={luckyInput}
                      disabled={isRolling || isAuto || luckyPicks.length >= 5}
                      onChange={(event) =>
                        setLuckyInput(
                          event.target.value.replace(/[^0-9]/g, "").slice(0, 2),
                        )
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          addLuckyPick();
                        }
                      }}
                      placeholder="0-99"
                      aria-label="Lucky number from 0 to 99"
                      className="w-24 px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-white font-black text-center focus-visible"
                    />
                    <button
                      type="button"
                      disabled={isRolling || isAuto || luckyPicks.length >= 5}
                      onClick={addLuckyPick}
                      className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-primary/15 border border-primary/30 text-primary hover:bg-primary/25 disabled:opacity-40"
                    >
                      Add number
                    </button>
                    <button
                      type="button"
                      disabled={isRolling || isAuto}
                      onClick={() => {
                        const picked = new Set();
                        while (picked.size < 5)
                          picked.add(Math.floor(Math.random() * 100));
                        setLuckyPicks([...picked].sort((a, b) => a - b));
                        setLuckyInput("");
                      }}
                      className="px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-white/5 border border-white/10 text-secondary hover:border-white/30"
                    >
                      Quick pick 5
                    </button>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 min-h-[2.5rem]">
                    {luckyPicks.length === 0 ? (
                      <p className="text-[10px] font-bold uppercase tracking-widest text-muted">
                        Pick 1 to 5 different numbers
                      </p>
                    ) : (
                      luckyPicks.map((pick) => (
                        <button
                          key={pick}
                          type="button"
                          disabled={isRolling || isAuto}
                          onClick={() => toggleLuckyPick(pick)}
                          aria-label={`Remove number ${pick}`}
                          className="px-3 py-2 rounded-full bg-primary text-[#071008] text-xs font-black border border-primary"
                        >
                          {pick} ✕
                        </button>
                      ))
                    )}
                  </div>
                  <div className="grid grid-cols-5 sm:grid-cols-6 gap-1.5">
                    {[...Array(100).keys()].map((num) => {
                      const active = luckyPicks.includes(num);
                      return (
                        <button
                          key={num}
                          type="button"
                          disabled={isRolling || isAuto}
                          onClick={() => toggleLuckyPick(num)}
                          aria-pressed={active}
                          aria-label={`Number ${num}`}
                          className={`py-1.5 rounded-lg text-[10px] font-black border transition-all ${
                            active
                              ? "bg-primary text-[#071008] border-primary"
                              : "bg-white/5 border-white/5 text-white/60 hover:border-primary/40"
                          }`}
                        >
                          {num}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-center text-[10px] font-bold uppercase tracking-widest text-muted">
                    {luckyPicks.length}/5 picked • matches pay 1→2×, 2→5×, 3→20×, 4→80×,
                    5→200×
                  </p>
                </div>
              )}

              {mode === "roulette" && (
                <div className="w-full max-w-2xl mb-10 space-y-4">
                  <div
                    className="flex flex-wrap justify-center gap-2"
                    role="group"
                    aria-label="Roulette outside bets"
                  >
                    {ROULETTE_OUTSIDE.map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        disabled={isRolling || isAuto}
                        aria-pressed={guess === value}
                        onClick={() => {
                          setGuess(value);
                          setError("");
                        }}
                        className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${
                          guess === value
                            ? "bg-primary text-[#071008] border-primary"
                            : "bg-white/5 border-white/10 text-white/80 hover:border-primary/40"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div
                    className="grid grid-cols-6 sm:grid-cols-8 gap-1.5"
                    role="radiogroup"
                    aria-label="Roulette numbers 0 to 36"
                  >
                    {[...Array(37).keys()].map((num) => {
                      const red = ROULETTE_RED.includes(num);
                      const active = guess === num;
                      return (
                        <button
                          key={num}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={`Roulette number ${num}`}
                          disabled={isRolling || isAuto}
                          onClick={() => {
                            setGuess(num);
                            setError("");
                          }}
                          className={`py-2 rounded-lg text-xs font-black border transition-all ${
                            active
                              ? "ring-2 ring-primary ring-offset-2 ring-offset-[#060a07] border-primary"
                              : "border-white/10"
                          } ${
                            num === 0
                              ? "bg-emerald-600/70 text-white"
                              : red
                                ? "bg-red-600/70 text-white"
                                : "bg-neutral-900 text-white"
                          }`}
                        >
                          {num}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-center text-[10px] font-bold uppercase tracking-widest text-muted">
                    {guess === null
                      ? "Pick a number (pays 36×) or an outside bet (pays 2×)"
                      : guess <= 36
                        ? `Number ${guess} — pays 36× if the ball lands on it`
                        : `${ROULETTE_OUTSIDE.find((o) => o.value === guess)?.label} — pays 2×`}
                  </p>
                </div>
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
                    <div className="flex items-center justify-between mb-3">
                      <div className="text-[10px] font-black text-muted uppercase tracking-widest">
                        Bet Amount
                      </div>
                      <div
                        className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest border ${
                          isUsdcTable
                            ? "bg-secondary/15 border-secondary/40 text-secondary"
                            : "bg-primary/15 border-primary/40 text-primary"
                        }`}
                      >
                        {activeSymbol} table
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <span className="text-3xl md:text-4xl font-black tracking-tighter">
                        {betAmount}{" "}
                        <span className="text-sm font-bold text-muted">
                          {activeSymbol}
                        </span>
                      </span>
                      <div className="flex gap-2">
                        {[10, 25, 50, 100].map((v) => (
                          <button
                            key={v}
                            type="button"
                            disabled={mode === "lotto" && v > 10}
                            title={
                              mode === "lotto" && v > 10
                                ? "Lucky 100 maximum bet is 10"
                                : undefined
                            }
                            onClick={() => setBetAmount(v)}
                            className={`px-3 py-1.5 rounded-lg text-[10px] font-black border transition-all focus-visible disabled:opacity-30 disabled:cursor-not-allowed ${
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
                      <span className="text-sm font-bold text-muted">{activeSymbol}</span>
                    </div>
                    <div className="text-[10px] text-secondary font-medium mt-1">
                      {isUpToMode(mode) ? "up to " : ""}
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
                  ) : address || demoMode ? (
                    selectionValid ? (
                      demoMode ? (
                        `DEMO ROLL FOR ${formatXlm(potential)} ${activeSymbol}`
                      ) : houseCommitStatus === "loading" ? (
                        "CHECKING THE HOUSE COMMITMENT…"
                      ) : houseCommit ? (
                        `ROLL FOR ${formatXlm(potential)} ${activeSymbol}`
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
                      className="ml-1 px-3 py-1 rounded-md bg-amber-400/20 text-amber-200 border border-amber-400/30 uppercase tracking-widest"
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
                  <p
                    role="alert"
                    className="text-center text-xs font-bold text-amber-300"
                  >
                    {error}
                  </p>
                )}

                {/* Screen readers hear the result; the dice card is visual only. */}
                <p className="sr-only" role="status" aria-live="polite">
                  {describeGame(game, isUsdcGame(game) ? "USDC" : "XLM")}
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
                      Your secret is on chain and the house secret was committed before
                      you bet. The house bot settles games on a schedule; you can reclaim
                      the bet once 24 hours have passed.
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
            <DailyChallenge settled={tokenSettled} streak={streak} />
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="metric"
            >
              <div className="flex justify-between items-center mb-4">
                <span className="text-xs font-black text-muted uppercase tracking-[0.2em]">
                  Live Profit · {activeSymbol} table
                </span>
                <TrendingUp className="w-4 h-4 text-secondary" />
              </div>
              <div
                className={`rounded-xl border px-4 py-3 ${
                  isUsdcTable
                    ? "border-secondary/20 bg-secondary/[0.04]"
                    : "border-primary/20 bg-primary/[0.04]"
                }`}
              >
                <p
                  className={`text-3xl font-black tracking-tighter ${activeStats.profit >= 0 ? "text-white" : "text-amber-400"}`}
                >
                  {activeStats.profit >= 0 ? "+" : ""}
                  {activeStats.profit.toFixed(2)}{" "}
                  <span className="text-sm font-bold text-muted">{activeSymbol}</span>
                </p>
                <p className="text-[10px] text-muted font-medium mt-1">
                  {activeStats.wins} win{activeStats.wins === 1 ? "" : "s"} /{" "}
                  {activeStats.count} game{activeStats.count === 1 ? "" : "s"} on the{" "}
                  {activeSymbol} table
                </p>
              </div>
              {streak > 0 && (
                <p className="text-[10px] font-black text-amber-300 mt-2 uppercase tracking-widest">
                  🔥 Win streak: {streak} — 3 wins in a row (any game) takes the jackpot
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
                <span className="text-xs font-bold text-muted">
                  on-chain {activeSymbol} pot
                </span>
              </div>
              <p className="text-[10px] text-muted font-medium mt-1">
                Each table has its own on-chain jackpot. 2% of every losing {activeSymbol}{" "}
                bet feeds this pot; three {activeSymbol} wins in a row takes it, paid in{" "}
                {activeSymbol}.
              </p>
            </motion.div>

            {/* History Feed */}
            <motion.div
              id="feed"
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

              <div className="flex gap-2 mb-5" role="tablist" aria-label="Feed filter">
                {[
                  ["all", "All players"],
                  ["mine", "My games"],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={feedFilter === key}
                    onClick={() => setFeedFilter(key)}
                    className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest border transition-all ${
                      feedFilter === key
                        ? "bg-primary text-[#071008] border-primary"
                        : "bg-white/5 border-white/10 text-muted hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mb-4 text-[9px] font-black uppercase tracking-widest text-muted">
                {activeSymbol} table only
              </p>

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
                                  : (FEED_ICONS[item.betType] ?? item.roll ?? "–")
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
                                ? `+${formatXlm(fromStroops(item.payout))} ${isUsdcGame(item) ? "USDC" : "XLM"}`
                                : item.status === "Refunded"
                                  ? "refunded"
                                  : item.status === "Settled"
                                    ? `-${formatXlm(wagered)} ${isUsdcGame(item) ? "USDC" : "XLM"}`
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
              id="leaderboard"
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
                          row.profitStroops >= 0 ? "text-secondary" : "text-amber-300"
                        }
                      >
                        {row.profitStroops >= 0 ? "+" : ""}
                        {Number(fromStroops(row.profitStroops)).toFixed(2)} {activeSymbol}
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
      ) : route === "games" ? (
        <section
          id="page-games"
          className="app-main w-full max-w-7xl mx-auto px-4 sm:px-6 mt-6 pb-32 lg:pb-20 relative z-10 fade-up"
        >
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.28em] text-primary mb-2">
                Game lobby
              </p>
              <h2 className="text-4xl md:text-5xl font-black tracking-tighter">
                Pick your game
              </h2>
              <p className="text-muted mt-2">
                Fourteen provably fair games. Every round settles on Soroban with the same
                commit-reveal engine.
              </p>
            </div>
            <a
              href="#/play"
              className="px-5 py-3 rounded-2xl bg-gradient-to-br from-[#c8ff7d] to-[#8ee25a] text-[#071008] text-[10px] font-black uppercase tracking-widest"
            >
              Back to table →
            </a>
          </div>
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {MODE_KEYS.map((key, index) => {
              const modeInfo = MODES[key];
              const mult = payoutMultiplier(key, defaultGuessFor(key));
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    chooseMode(key);
                    navigate("play");
                  }}
                  style={{ animationDelay: `${index * 35}ms` }}
                  className={`fade-up lift text-left rounded-3xl border p-5 backdrop-blur bg-white/[0.025] ${
                    mode === key ? "border-primary/40 lime-ring" : "border-white/5"
                  }`}
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-2xl">
                      {MODE_EMOJI[key] ?? "🎲"}
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[9px] font-black uppercase tracking-widest text-muted">
                      {modeInfo.group}
                    </span>
                  </div>
                  <h3 className="text-xl font-black tracking-tight mb-1">
                    {modeInfo.label}
                  </h3>
                  <p className="text-xs text-muted mb-2 leading-relaxed">
                    {MODE_TAGLINES[key] ?? modeInfo.hint}
                  </p>
                  <p className="text-[11px] text-white/60 mb-4 leading-relaxed">
                    {modeInfo.how}
                  </p>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-widest text-primary">
                      {isUpToMode(key) ? "up to " : ""}
                      {mult}× payout
                    </span>
                    <span className="text-[10px] font-black uppercase tracking-widest text-white/70">
                      {mode === key ? "Selected · Play →" : "Play →"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : route === "feed" ? (
        <section
          id="page-feed"
          className="app-main w-full max-w-5xl mx-auto px-4 sm:px-6 mt-6 pb-32 lg:pb-20 relative z-10 fade-up"
        >
          <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.28em] text-primary mb-2">
                On-chain activity
              </p>
              <h2 className="text-4xl font-black tracking-tighter">Roll feed</h2>
              <p className="text-muted mt-2">
                Live settled {activeSymbol} games from every player on the {activeSymbol}{" "}
                table.
              </p>
            </div>
            <div className="flex gap-2" role="tablist" aria-label="Feed filter">
              {[
                ["all", "All players"],
                ["mine", "My games"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={feedFilter === key}
                  onClick={() => setFeedFilter(key)}
                  className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${
                    feedFilter === key
                      ? "bg-primary text-[#071008] border-primary"
                      : "bg-white/5 border-white/10 text-muted hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="stage p-6 sm:p-8">
            {feedItems.length === 0 ? (
              <div className="text-center py-20 opacity-30">
                <History className="w-12 h-12 mx-auto mb-4" />
                <p className="text-xs font-black tracking-widest uppercase">
                  {feedFilter === "mine" ? "No games played yet" : "Awaiting activity"}
                </p>
                {feedFilter === "mine" && (
                  <a
                    href="#/play"
                    className="inline-block mt-4 text-[10px] font-black uppercase tracking-widest text-primary"
                  >
                    Play your first round →
                  </a>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {feedItems.map((item) => {
                  const wagered = fromStroops(item.betAmount ?? 0);
                  const won = item.payout > 0;
                  const sum = (item.roll ?? 0) + (item.rollTwo ?? 0);
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-4 rounded-2xl bg-white/[0.02] border border-white/5 hover:bg-white/5 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg font-black ${won ? "bg-primary text-[#071008]" : "bg-white/5 text-muted"}`}
                        >
                          {item.status === "Settled"
                            ? item.betType === 3
                              ? sum
                              : (FEED_ICONS[item.betType] ?? item.roll ?? "–")
                            : "…"}
                        </div>
                        <div>
                          <p className="text-[10px] font-black text-muted uppercase tracking-widest">
                            {modeLabel(item)} • #{item.id}
                          </p>
                          <p className="text-[10px] font-bold opacity-40 font-mono">
                            {shortAddress(item.player)} · {item.status}
                          </p>
                        </div>
                      </div>
                      <p
                        className={`text-sm font-black ${won ? "text-primary" : "text-muted"}`}
                      >
                        {won
                          ? `+${formatXlm(fromStroops(item.payout))} ${isUsdcGame(item) ? "USDC" : "XLM"}`
                          : item.status === "Refunded"
                            ? "refunded"
                            : item.status === "Settled"
                              ? `-${formatXlm(wagered)} ${isUsdcGame(item) ? "USDC" : "XLM"}`
                              : "…"}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : route === "leaders" ? (
        <section
          id="page-leaders"
          className="app-main w-full max-w-4xl mx-auto px-4 sm:px-6 mt-6 pb-32 lg:pb-20 relative z-10 fade-up"
        >
          <p className="text-[10px] font-black uppercase tracking-[0.28em] text-primary mb-2">
            Hall of fame
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
            <h2 className="text-4xl font-black tracking-tighter">
              Top players · {activeSymbol}
            </h2>
            <div
              className="grid grid-cols-2 gap-2 w-full sm:w-auto"
              role="group"
              aria-label="Leaderboard token"
            >
              {[
                ["xlm", "XLM table"],
                ["usdc", "USDC table"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={token === key}
                  disabled={isRolling || isAuto || phase === "waiting"}
                  onClick={() => chooseToken(key)}
                  className={`token-option token-option-compact ${token === key ? "is-active" : ""}`}
                >
                  <span className="token-option-title">{label}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="text-muted mb-8">
            Net {activeSymbol} profit across recent settled games on the {activeSymbol}{" "}
            table, indexed from on-chain history. The other table is never mixed in.
          </p>
          <div className="stage p-6 sm:p-8 mb-6">
            {leaders.length === 0 ? (
              <p className="text-xs font-bold text-muted uppercase tracking-widest py-10 text-center">
                No settled {activeSymbol} games yet — be the first name here.
              </p>
            ) : (
              <ol className="space-y-2.5">
                {leaders.map((row, index) => (
                  <li
                    key={row.player}
                    className="flex items-center justify-between rounded-2xl border border-white/5 bg-white/[0.02] px-5 py-4"
                  >
                    <span className="flex items-center gap-4">
                      <span
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black ${
                          index === 0
                            ? "bg-amber-300 text-black"
                            : index === 1
                              ? "bg-white/80 text-black"
                              : index === 2
                                ? "bg-amber-700 text-white"
                                : "bg-white/5 text-muted"
                        }`}
                      >
                        {index + 1}
                      </span>
                      <span className="font-mono text-xs sm:text-sm text-white/80">
                        {row.player?.slice(0, 8)}…{row.player?.slice(-6)}
                      </span>
                    </span>
                    <span
                      className={`text-sm font-black ${
                        row.profitStroops >= 0 ? "text-primary" : "text-amber-300"
                      }`}
                    >
                      {row.profitStroops >= 0 ? "+" : ""}
                      {Number(fromStroops(row.profitStroops)).toFixed(2)} {activeSymbol}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="metric">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted mb-1">
                Your {activeSymbol} profit
              </p>
              <p
                className={`text-2xl font-black ${isUsdcTable ? "text-secondary" : "text-primary"}`}
              >
                {activeStats.profit.toFixed(2)} {activeSymbol}
              </p>
            </div>
            <div className="metric">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted mb-1">
                Your {activeSymbol} wins
              </p>
              <p className="text-2xl font-black">{activeStats.wins}</p>
            </div>
            <div className="metric">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted mb-1">
                Your {activeSymbol} games
              </p>
              <p className="text-2xl font-black">{activeStats.count}</p>
            </div>
            <div className="metric">
              <p className="text-[9px] font-black uppercase tracking-widest text-muted mb-1">
                Jackpot ({activeSymbol} table)
              </p>
              <p className="text-2xl font-black text-amber-300">
                {Number(fromStroops(jackpot)).toFixed(2)}
              </p>
            </div>
          </div>
        </section>
      ) : route === "agent" ? (
        <section
          id="page-agent"
          className="app-main w-full max-w-5xl mx-auto px-4 sm:px-6 mt-6 pb-32 lg:pb-20 relative z-10 fade-up"
        >
          <AgentPanel />
        </section>
      ) : route === "draw" ? (
        <div className="app-main w-full max-w-5xl mx-auto px-4 sm:px-6 mt-6 pb-32 lg:pb-20 relative z-10 fade-up">
          <DailyDraw address={address} />
        </div>
      ) : route === "wallet" ? (
        <div className="app-main w-full max-w-5xl mx-auto px-4 sm:px-6 mt-6 pb-32 lg:pb-20 relative z-10 fade-up">
          <WalletPage address={address} settled={tokenSettled} token={token} />
        </div>
      ) : route === "fairness" ? (
        <section
          id="page-fairness"
          className="app-main w-full max-w-5xl mx-auto px-4 sm:px-6 mt-6 pb-32 lg:pb-20 relative z-10 fade-up"
        >
          <FairnessPanel />
        </section>
      ) : null}

      <Toasts
        items={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      <footer className="app-footer w-full max-w-7xl mx-auto px-4 sm:px-6 py-12 flex flex-col md:flex-row flex-wrap justify-between items-start md:items-center gap-4 md:gap-6 opacity-40 hover:opacity-70 transition-opacity">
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
