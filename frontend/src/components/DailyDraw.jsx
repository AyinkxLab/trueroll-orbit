import { useCallback, useEffect, useState } from "react";
import {
  Asset,
  BASE_FEE,
  Horizon,
  Networks,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import { signTransaction } from "@stellar/freighter-api";
import { Gift, Ticket, Trophy, Timer } from "lucide-react";
import { API_URL } from "../lib/api";

const short = (value) => (value ? `${value.slice(0, 6)}…${value.slice(-4)}` : "");
const xlm = (stroops) => (Number(stroops || 0) / 10_000_000).toFixed(2);

const formatLeft = (iso) => {
  const diff = Math.max(0, new Date(iso).getTime() - Date.now());
  const h = Math.floor(diff / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1000);
  return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
};

const DailyDraw = ({ address, apiUrl = API_URL }) => {
  const [info, setInfo] = useState(null);
  const [house, setHouse] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    try {
      const [lotteryRes, houseRes] = await Promise.all([
        fetch(`${apiUrl}/api/lottery/`),
        fetch(`${apiUrl}/api/house`),
      ]);
      if (lotteryRes.ok) setInfo(await lotteryRes.json());
      if (houseRes.ok) {
        const data = await houseRes.json();
        if (data.house) setHouse(data.house);
      }
    } catch {
      /* backend optional */
    }
  }, [apiUrl]);

  useEffect(() => {
    let active = true;
    const fetchInfo = () =>
      Promise.all([fetch(`${apiUrl}/api/lottery/`), fetch(`${apiUrl}/api/house`)])
        .then(async ([lotteryRes, houseRes]) => {
          if (!active) return;
          if (lotteryRes.ok) setInfo(await lotteryRes.json());
          if (houseRes.ok) {
            const data = await houseRes.json();
            if (active && data.house) setHouse(data.house);
          }
        })
        .catch(() => {});
    fetchInfo();
    const poll = setInterval(fetchInfo, 15000);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, [apiUrl]);

  const enter = async () => {
    if (!address || !info || !house) return;
    setError("");
    setBusy(true);
    try {
      const server = new Horizon.Server("https://horizon-testnet.stellar.org");
      const account = await server.loadAccount(address);
      const tx = new TransactionBuilder(account, {
        fee: BASE_FEE,
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(
          {
            type: "payment",
            destination: house,
            asset: Asset.native(),
            amount: "1",
          },
          `dd:${info.day}`,
        )
        .setTimeout(120)
        .build();
      const signedXdr = await signTransaction(tx.toXDR(), {
        networkPassphrase: Networks.TESTNET,
        address,
      });
      const signed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
      const sent = await server.submitTransaction(signed);
      const res = await fetch(
        `${apiUrl}/api/lottery/enter?player=${address}&tx=${sent.hash}&house=${house}`,
        { method: "POST" },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not enter the draw.");
      setDone(true);
      await load();
    } catch (e) {
      setError(e?.message || "Entry failed.");
    } finally {
      setBusy(false);
    }
  };

  const entered = Boolean(info?.entries?.includes(address));
  const pot = info?.potStroops ?? 0;

  return (
    <section id="page-draw" className="space-y-6">
      <div className="stage p-8 sm:p-10">
        <div className="flex items-center gap-3 mb-2">
          <Gift className="w-5 h-5 text-primary" />
          <h2 className="text-2xl sm:text-3xl font-black tracking-tighter">Daily Draw</h2>
        </div>
        <p className="text-sm text-muted mb-8 max-w-2xl">
          One shared pot for everyone playing today. Entry is 1 testnet XLM; at 20:00 UTC
          the Worker draws one winner and pays the pot on-chain. One entry per wallet per
          day.
        </p>

        <div className="grid sm:grid-cols-3 gap-4 mb-8">
          <div className="rounded-2xl border border-primary/20 bg-primary/[0.04] p-5">
            <p className="text-[9px] font-black uppercase tracking-[0.22em] text-muted mb-1">
              Today&apos;s pot
            </p>
            <p className="text-3xl font-black text-primary">{xlm(pot)} XLM</p>
            <p className="text-[10px] text-muted mt-1">
              {info?.entries?.length ?? 0} entries
            </p>
          </div>
          <div className="rounded-2xl border border-white/5 bg-white/[0.02] p-5">
            <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.22em] text-muted mb-1">
              <Timer className="w-3 h-3" /> Draw closes in
            </p>
            <p className="text-2xl font-black" aria-live="off">
              {info?.cutoff ? formatLeft(info.cutoff) : "—"}
            </p>
            <p className="text-[10px] text-muted mt-1">
              Day {info?.day ?? "—"} · 20:00 UTC
            </p>
          </div>
          <div className="rounded-2xl border border-white/5 bg-white/[0.02] p-5">
            <p className="text-[9px] font-black uppercase tracking-[0.22em] text-muted mb-1">
              Entry
            </p>
            <p className="text-2xl font-black">1 XLM</p>
            <p className="text-[10px] text-muted mt-1">
              Paid straight to the house account.
            </p>
          </div>
        </div>

        {address ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={enter}
              disabled={busy || entered || done || !info || !house}
              className="px-6 py-3 rounded-xl bg-gradient-to-br from-[#c8ff7d] to-[#8ee25a] text-[#071008] text-xs font-black uppercase tracking-widest disabled:opacity-40 disabled:grayscale"
            >
              <Ticket className="inline w-4 h-4 mr-2" />
              {entered || done
                ? "You're in today's draw"
                : busy
                  ? "Sending 1 XLM…"
                  : "Enter with 1 XLM"}
            </button>
            {error && (
              <p role="alert" className="text-xs font-bold text-amber-300">
                {error}
              </p>
            )}
          </div>
        ) : (
          <p className="text-xs font-bold text-muted">
            Connect your wallet in the header to enter.
          </p>
        )}
      </div>

      <div className="stage p-8">
        <div className="flex items-center gap-2 mb-5">
          <Trophy className="w-4 h-4 text-amber-300" />
          <h3 className="text-lg font-black tracking-tighter">Recent draws</h3>
        </div>
        {info?.draws?.length ? (
          <ul className="space-y-2">
            {info.draws.map((draw) => (
              <li
                key={draw.day}
                className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3 text-xs font-bold"
              >
                <span className="text-muted">{draw.day}</span>
                <span className="font-mono text-white/80">
                  {draw.winner ? short(draw.winner) : "No entries"}
                </span>
                <span className="text-primary">
                  {draw.paidStroops ? `+${xlm(draw.paidStroops)} XLM` : "—"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] font-bold text-muted">
            No draws yet — the first draw happens at 20:00 UTC.
          </p>
        )}
      </div>
    </section>
  );
};

export default DailyDraw;
