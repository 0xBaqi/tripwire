"use client";
// Public traction numbers, read from trades indexed off the chain. Tripwire's
// own wallets (keeper, gas sponsor, test wallets) are excluded.
import { useEffect, useState } from "react";
import { accountUrl, txUrl, CLUSTER } from "@/lib/cluster";
import { internalTradeCount, recentMarkets, recentTrades, tradeStats, type MarketRow, type Trade, type TradeStats } from "@/lib/data";
import { ago, marketLabel, short, usd } from "./fmt";
import { SiteFooter, SiteHeader } from "./SiteHeader";

export function StatsView() {
  const [stats, setStats] = useState<TradeStats | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [markets, setMarkets] = useState<Map<string, MarketRow>>(new Map());
  const [internal, setInternal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const load = () =>
      Promise.all([tradeStats(), recentTrades(50), recentMarkets(Math.floor(Date.now() / 1000) - 30 * 86_400), internalTradeCount()])
        .then(([s, t, m, i]) => {
          setStats(s);
          setTrades(t);
          setMarkets(new Map(m.map((r) => [r.market_pda, r])));
          setInternal(i);
          setError(null);
        })
        .catch((e) => setError(String(e)))
        .finally(() => setLoaded(true));
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    return () => clearInterval(id);
  }, []);

  const sym = CLUSTER.usdcSymbol;
  return (
    <div className="page">
      <SiteHeader />
      <main className="wrap stack">
        <section className="pagehead">
          <p className="eyebrow">Traction · read from the chain</p>
          <h1>Who's buying cover</h1>
          <p className="sub">
            Every pm-AMM trade on a Tripwire market, indexed from Solana every 10 minutes. Tripwire's own wallets (keeper, gas sponsor,
            test wallets) are left out{internal ? `: ${internal} internal transactions excluded` : ""}.
          </p>
        </section>

        {error && <p className="warn">{error}</p>}

        <section className="kpis">
          <div className="kpi">
            <span>Traders</span>
            <strong>{stats ? stats.traders : "—"}</strong>
            <small>unique wallets</small>
          </div>
          <div className="kpi">
            <span>Cover bought</span>
            <strong>{stats ? stats.cover_buys : "—"}</strong>
            <small>{stats ? `${stats.trades} trades incl. sells` : ""}</small>
          </div>
          <div className="kpi">
            <span>Volume</span>
            <strong>{stats ? usd(stats.volume_usdc, 0) : "—"}</strong>
            <small>{sym} through pm-AMM</small>
          </div>
          <div className="kpi">
            <span>Fees</span>
            <strong>{stats ? usd(stats.fees_usdc) : "—"}</strong>
            <small>2% swap fee: half to PREDICT's DAO, half to Tripwire as market creator</small>
          </div>
          <div className="kpi">
            <span>Paid out</span>
            <strong>{stats ? usd(stats.paid_out_usdc, 0) : "—"}</strong>
            <small>
              claimed by outside traders. Every settlement payout, ours included, is on <a href="/evidence">Evidence</a>
            </small>
          </div>
        </section>

        <section className="card">
          <div className="cardhead">
            <h2>Latest activity</h2>
            {stats?.last_trade_ts && <span className="muted">last trade {ago(stats.last_trade_ts)}</span>}
          </div>
          {!loaded ? (
            <p className="muted">Loading trades from the indexer…</p>
          ) : !trades.length ? (
            <p className="muted">No outside trades yet.</p>
          ) : (
            <div className="scroll">
              <table className="ladder">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Market</th>
                    <th>Action</th>
                    <th>{sym}</th>
                    <th>Shares</th>
                    <th>Wallet</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {trades.map((t) => {
                    const m = markets.get(t.market_pda);
                    return (
                      <tr key={t.signature}>
                        <td className="muted">{ago(t.ts)}</td>
                        <td>{m ? marketLabel(m) : short(t.market_pda)}</td>
                        <td>{t.kind === "buy" ? `buy ${t.side?.toUpperCase() ?? ""}` : t.kind === "sell" ? `sell ${t.side?.toUpperCase() ?? ""}` : "claim"}</td>
                        <td>{usd(t.usdc)}</td>
                        <td>{t.shares.toFixed(2)}</td>
                        <td>
                          <a href={accountUrl(t.trader)} target="_blank" rel="noreferrer">
                            {short(t.trader)}
                          </a>
                        </td>
                        <td>
                          <a href={txUrl(t.signature)} target="_blank" rel="noreferrer">
                            tx ↗
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
