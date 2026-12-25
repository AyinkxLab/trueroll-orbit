import { useCallback, useEffect, useState } from "react";
import { Wallet, Coins, TrendingUp, ExternalLink, CheckCircle2 } from "lucide-react";
import { API_URL } from "../lib/api";
import { isUsdcGame } from "../lib/contract";

const short = (value) => (value ? `${value.slice(0, 6)}…${value.slice(-4)}` : "");
const xlm = (stroops) => (Number(stroops || 0) / 10_000_000).toFixed(2);
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

const WalletPage = ({ address, settled = [], token = "xlm", apiUrl = API_URL }) => {
  const usdcTable = token === "usdc";
  const symbol = usdcTable ? "USDC" : "XLM";
  const [balance, setBalance] = useState(null);
  const [games, setGames] = useState([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!address) return;
    setError("");
    try {
      const res = await fetch(`https://horizon-testnet.stellar.org/accounts/${address}`, {
        signal: AbortSignal.timeout(12000),
      });
      if (res.ok) {
        const data = await res.json();
        const match = (data.balances || []).find((b) =>
          usdcTable
            ? b.asset_code === "USDC" && b.asset_issuer === USDC_ISSUER
            : b.asset_type === "native",
        );
        setBalance(match ? Number(match.balance) : 0);
      } else if (res.status === 404) {
        setBalance(null);
      }
    } catch {
      /* horizon optional */
    }
    try {
      const res = await fetch(`${apiUrl}/api/history?limit=25`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.games)) {
          setGames(data.games.filter((game) => isUsdcGame(game) === usdcTable));
        }
      }
    } catch {
      /* backend optional */
    }
  }, [address, apiUrl, usdcTable]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await load();
    };
    run();
    const timer = setInterval(run, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [load]);

  const mine = (() => {
    const byId = new Map();
    [...settled, ...games].forEach((game) => {
      if (game && game.player === address && game.status === "Settled") {
        byId.set(game.id, game);
      }
    });
    return [...byId.values()].sort((a, b) => b.id - a.id);
  })();

  const totals = mine.reduce(
    (acc, game) => {
      const bet = Number(game.betAmount || 0);
      const payout = Number(game.payout || 0);
      return {
        wagered: acc.wagered + bet,
        won: acc.won + payout,
        wins: acc.wins + (payout > bet ? 1 : 0),
      };
    },
    { wagered: 0, won: 0, wins: 0 },
  );

  return (
    <section id="page-wallet" className="space-y-6">
      <div className="stage p-8 sm:p-10">
        <div className="flex items-center gap-3 mb-2">
          <Wallet className="w-5 h-5 text-primary" />
          <h2 className="text-2xl sm:text-3xl font-black tracking-tighter">
            Wallet · {symbol} table
          </h2>
        </div>
        <p className="text-sm text-muted mb-8 max-w-2xl">
          Winnings are paid straight to your wallet by the contract the moment a round
          settles — there is nothing to withdraw. This page is a read-only view of your
          testnet {symbol} balance and {symbol} payouts only.
        </p>

        {!address ? (
          <p className="text-sm font-bold text-muted">
            Connect Freighter in the header to see your wallet.
          </p>
        ) : (
          <>
            <div className="grid sm:grid-cols-3 gap-4 mb-4">
              <div className="rounded-2xl border border-primary/20 bg-primary/[0.04] p-5">
                <p className="text-[9px] font-black uppercase tracking-[0.22em] text-muted mb-1">
                  {symbol} balance
                </p>
                <p className="text-3xl font-black text-primary">
                  {balance === null ? "—" : `${balance.toFixed(2)} ${symbol}`}
                </p>
                <p className="text-[10px] text-muted mt-1 font-mono">{short(address)}</p>
              </div>
              <div className="rounded-2xl border border-white/5 bg-white/[0.02] p-5">
                <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.22em] text-muted mb-1">
                  <TrendingUp className="w-3 h-3" /> Paid out to you
                </p>
                <p className="text-3xl font-black">
                  {xlm(totals.won)} {symbol}
                </p>
                <p className="text-[10px] text-muted mt-1">
                  {totals.wins} win{totals.wins === 1 ? "" : "s"} in recent games
                </p>
              </div>
              <div className="rounded-2xl border border-white/5 bg-white/[0.02] p-5">
                <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.22em] text-muted mb-1">
                  <Coins className="w-3 h-3" /> Net result
                </p>
                <p
                  className={`text-3xl font-black ${totals.won - totals.wagered >= 0 ? "text-primary" : "text-amber-300"}`}
                >
                  {totals.won - totals.wagered >= 0 ? "+" : ""}
                  {xlm(totals.won - totals.wagered)} {symbol}
                </p>
                <p className="text-[10px] text-muted mt-1">
                  {xlm(totals.wagered)} {symbol} wagered
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-muted">
              <span className="flex items-center gap-1.5 text-primary">
                <CheckCircle2 className="w-3.5 h-3.5" /> Payouts are automatic
              </span>
              <a
                href={`https://stellar.expert/explorer/testnet/account/${address}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 hover:text-white"
              >
                View account on explorer <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={`https://friendbot.stellar.org/?addr=${address}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white"
              >
                Fund with Friendbot
              </a>
            </div>
            {error && <p className="mt-3 text-xs text-amber-300">{error}</p>}
          </>
        )}
      </div>

      <div className="stage p-8">
        <h3 className="text-lg font-black tracking-tighter mb-5">
          Your {symbol} payouts
        </h3>
        {!address ? (
          <p className="text-[11px] font-bold text-muted">
            Connect your wallet to see payouts.
          </p>
        ) : mine.length === 0 ? (
          <p className="text-[11px] font-bold text-muted">
            No settled {symbol} games for this wallet yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {mine.slice(0, 15).map((game) => {
              const won = Number(game.payout) > Number(game.betAmount);
              return (
                <li
                  key={game.id}
                  className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3 text-xs font-bold"
                >
                  <span className="text-muted">
                    Game #{game.id} ·{" "}
                    {Number(game.rollTwo ? game.roll + "/" + game.rollTwo : game.roll)}
                  </span>
                  <span className={won ? "text-primary" : "text-muted"}>
                    {Number(game.payout) > 0
                      ? `+${xlm(game.payout)} ${symbol}`
                      : `-${xlm(game.betAmount)} ${symbol}`}
                  </span>
                  <a
                    href={`https://stellar.expert/explorer/testnet/account/${address}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`View game ${game.id} on explorer`}
                    className="text-muted hover:text-white"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
};

export default WalletPage;
