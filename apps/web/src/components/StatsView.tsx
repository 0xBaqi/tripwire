"use client";
// Public traction numbers, read from trades indexed off the chain. Tripwire's
// own wallets (keeper, gas sponsor, test wallets) are excluded.
import { useEffect, useState } from "react";
import { accountUrl, txUrl, CLUSTER } from "@/lib/cluster";
import { internalTradeCount, recentMarkets, recentTrades, type MarketRow, type Trade } from "@/lib/data";
import { ago, marketLabel, short, usd } from "./fmt";
import { SiteFooter, SiteHeader } from "./SiteHeader";

// Stress tests: wallets that deliberately bought far above the model to break
// the pools (Dec 6), or bought and sold ~$700 in the same minute (Dec 7). Real
// trades, but not demand, so they're counted apart. [wallet, from, to] in UTC.
const STRESS: [string, number, number][] = [
  ["3wffLoBxZoCTddUFWkguJFyxEQ12VhpUjvyJK4ryJd8B", Date.UTC(2026, 11, 6, 8, 0) / 1000, Date.UTC(2026, 11, 6, 10, 0) / 1000],
  ["EeYCWfS7sH68vo8mAc96CtgpdpgvZeexd39BL5EK1Q9N", Date.UTC(2026, 11, 6, 8, 0) / 1000, Date.UTC(2026, 11, 6, 10, 0) / 1000],
  ["Cm5685vXa1VeVTL3Bhcp8vmNecXpjASmsfqQiZtp7CQs", Date.UTC(2026, 11, 7, 19, 0) / 1000, Date.UTC(2026, 11, 8, 0, 0) / 1000],
];
const isStress = (t: Trade) => STRESS.some(([w, from, to]) => t.trader === w && t.ts >= from && t.ts < to);

interface Split {
  wallets: number;
  buys: number;
  paidIn: number;
  sold: number;
  claimed: number;
  fees: number;
}

function split(trades: Trade[]): Split {
  const s: Split = { wallets: new Set(trades.map((t) => t.trader)).size, buys: 0, paidIn: 0, sold: 0, claimed: 0, fees: 0 };
  for (const t of trades) {
    s.fees += t.fee ?? 0;
    if (t.kind === "buy") {
      s.buys++;
      s.paidIn += t.usdc;
    } else if (t.kind === "sell") s.sold += t.usdc;
    else s.claimed += t.usdc;
  }
  return s;
}

export function StatsView() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [markets, setMarkets] = useState<Map<string, MarketRow>>(new Map());
  const [internal, setInternal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const load = () =>
      Promise.all([recentTrades(1000), recentMarkets(Math.floor(Date.now() / 1000) - 30 * 86_400), internalTradeCount()])
        .then(([t, m, i]) => {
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
  const demand = split(trades.filter((t) => !isStress(t)));
  const stress = split(trades.filter(isStress));
  const lastTs = trades[0]?.ts;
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

        {loaded && !error && (
          <>
            <section className="card accent">
              <div className="cardhead">
                <h2>Real demand</h2>
                <span className="muted">outside traders buying cover for themselves</span>
              </div>
              <div className="kpis">
                <div className="kpi">
                  <span>Traders</span>
                  <strong>{demand.wallets}</strong>
                  <small>outside wallets</small>
                </div>
                <div className="kpi">
                  <span>Paid for cover</span>
                  <strong>{usd(demand.paidIn)}</strong>
                  <small>{demand.buys} buys, test {sym}</small>
                </div>
                <div className="kpi">
                  <span>Paid back</span>
                  <strong>{usd(demand.claimed + demand.sold)}</strong>
                  <small>
                    {usd(demand.claimed)} claimed after a touch{demand.sold ? `, ${usd(demand.sold)} sold back` : ""}
                  </small>
                </div>
                <div className="kpi">
                  <span>Tripwire's fee</span>
                  <strong>{usd(demand.fees / 2)}</strong>
                  <small>1% creator share. The other 1% goes to PREDICT's DAO</small>
                </div>
              </div>
              <p className="sub">
                Small numbers, all devnet test money. The point is the loop: a trader bought cover, SOL touched the barrier, and he claimed
                the payout from his own wallet. Every settlement is on <a href="/evidence">Evidence</a>.
              </p>
            </section>

            {stress.buys > 0 && (
              <section className="card dim">
                <div className="cardhead">
                  <h2>Stress test · not demand</h2>
                  <span className="muted">Dec 6–7</span>
                </div>
                <p className="sub">
                  {stress.wallets} testers deliberately bought far above the model to push thin pools: {stress.buys} buys,{" "}
                  {usd(stress.paidIn)}. It found real pricing gaps, and it's why some rungs are tagged overpriced. These trades are real and
                  on-chain, but they aren't anyone buying protection, so they're kept out of the numbers above.
                </p>
              </section>
            )}
          </>
        )}

        <section className="card">
          <div className="cardhead">
            <h2>Latest activity</h2>
            {lastTs && <span className="muted">last trade {ago(lastTs)}</span>}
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
                  {trades.slice(0, 50).map((t) => {
                    const m = markets.get(t.market_pda);
                    return (
                      <tr key={t.signature}>
                        <td className="muted">{ago(t.ts)}</td>
                        <td>{m ? marketLabel(m) : short(t.market_pda)}</td>
                        <td>
                          {t.kind === "buy" ? `buy ${t.side?.toUpperCase() ?? ""}` : t.kind === "sell" ? `sell ${t.side?.toUpperCase() ?? ""}` : "claim"}
                          {isStress(t) && <span className="tag">stress test</span>}
                        </td>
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
