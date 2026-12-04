"use client";
// Every market's settlement record: the rule, the touching print (or the
// window's extreme), how many Pyth samples were checked, and the on-chain
// resolve transaction. Open markets show their progress so far.
import { useEffect, useState } from "react";
import { accountUrl, txUrl } from "@/lib/cluster";
import { claimsOn, evidenceMarkets, extremeBetween, sampleCount, type EvidenceRow, type Sample, type Trade } from "@/lib/data";
import { short, usd, when } from "./fmt";
import { SiteFooter, SiteHeader } from "./SiteHeader";

interface Live {
  extreme: Sample | null;
  samples: number;
}

const STATUS: Record<EvidenceRow["status"], { label: string; cls: string }> = {
  open: { label: "open", cls: "open" },
  touched: { label: "touched · pays at expiry", cls: "touched" },
  held: { label: "held for review", cls: "held" },
  resolved_yes: { label: "resolved YES", cls: "yes" },
  resolved_no: { label: "resolved NO", cls: "no" },
};

export function EvidenceView() {
  const [rows, setRows] = useState<EvidenceRow[]>([]);
  const [live, setLive] = useState<Record<string, Live>>({});
  const [claims, setClaims] = useState<Record<string, Trade[]>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const now = Math.floor(Date.now() / 1000);
        // Duplicates hidden from the app go last; they still settle normally.
        const ms = (await evidenceMarkets(now - 14 * 86_400)).sort((a, b) => Number(a.listed === false) - Number(b.listed === false));
        setRows(ms);
        const won = ms.filter((m) => m.status === "resolved_yes").map((m) => m.market_pda);
        const paid = await claimsOn(won).catch(() => [] as Trade[]);
        const byMarket: Record<string, Trade[]> = {};
        for (const c of paid) (byMarket[c.market_pda] ??= []).push(c);
        setClaims(byMarket);
        const unresolved = ms.filter((m) => m.status === "open" || m.status === "touched");
        const entries = await Promise.all(
          unresolved.map(async (m) => {
            const to = Math.min(now, m.end_ts);
            const [extreme, samples] = await Promise.all([extremeBetween(m.asset, m.open_ts, to, m.direction), sampleCount(m.asset, m.open_ts, to)]);
            return [m.market_pda, { extreme, samples }] as const;
          }),
        );
        setLive(Object.fromEntries(entries));
        setError(null);
      } catch (e) {
        setError(String(e));
      } finally {
        setLoaded(true);
      }
    };
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="page">
      <SiteHeader />
      <main className="wrap stack">
        <section className="pagehead">
          <p className="eyebrow">Resolution evidence</p>
          <h1>Every decision, with its proof</h1>
          <p className="sub">
            Tripwire's keeper is the resolver on pm-AMM, so every settlement is published here: the Pyth print that touched (or the window's
            extreme if none did), how many samples were checked, and the resolve transaction. Bad prints are refused; if an exchange
            cross-check disagrees with Pyth, the market is held instead of settled.{" "}
            <a href="https://github.com/0xBaqi/tripwire/blob/main/docs/RESOLUTION.md" target="_blank" rel="noreferrer">
              Read the rule ↗
            </a>
          </p>
        </section>

        {error && <p className="warn">{error}</p>}
        {loaded && !rows.length && <p className="muted">No markets yet.</p>}

        <section className="card">
          <h2>Markets, last 14 days</h2>
          {rows.map((m) => {
            const st = STATUS[m.status];
            const ev = m.evidence;
            const l = live[m.market_pda];
            const touchVerb = m.direction === "down" ? "at or below" : "at or above";
            return (
              <article key={m.market_pda} className="ev">
                <div className="evtop">
                  <div className="q">
                    Will {m.asset} touch <strong>{usd(m.barrier)}</strong> ({m.direction === "down" ? "below" : "above"}) by{" "}
                    {new Date(m.end_ts * 1000).toUTCString().slice(5, 22)} UTC?
                  </div>
                  <span>
                    {m.listed === false && <span className="muted fine">duplicate, not offered in the app · </span>}
                    <span className={`pill ${st.cls}`}>{st.label}</span>
                  </span>
                </div>
                <dl className="evgrid">
                  <div>
                    <dt>Rule</dt>
                    <dd>YES if any Pyth sample {touchVerb} the barrier</dd>
                  </div>
                  <div>
                    <dt>Window</dt>
                    <dd>
                      {when(m.open_ts)} → {when(m.end_ts)}
                    </dd>
                  </div>
                  <div>
                    <dt>Opened at</dt>
                    <dd>
                      {usd(m.reference_price)} · {(m.initial_price_bps / 100).toFixed(1)}% odds
                    </dd>
                  </div>
                  {m.touch_price != null && (
                    <div>
                      <dt>Touching print</dt>
                      <dd>
                        {usd(m.touch_price)} at {m.touch_ts ? when(m.touch_ts) : "—"}
                      </dd>
                    </div>
                  )}
                  {l && (
                    <>
                      <div>
                        <dt>{m.direction === "down" ? "Low" : "High"} so far</dt>
                        <dd>{l.extreme ? `${usd(l.extreme.price)} · ${when(l.extreme.ts)}` : "—"}</dd>
                      </div>
                      <div>
                        <dt>Samples so far</dt>
                        <dd>{l.samples.toLocaleString()}</dd>
                      </div>
                    </>
                  )}
                  {ev && (
                    <>
                      {ev.windowExtreme != null && (
                        <div>
                          <dt>Window {m.direction === "down" ? "low" : "high"}</dt>
                          <dd>{usd(ev.windowExtreme)}</dd>
                        </div>
                      )}
                      {ev.sampleCount != null && (
                        <div>
                          <dt>Samples checked</dt>
                          <dd>
                            {ev.sampleCount.toLocaleString()} Pyth{ev.candleCount ? ` · ${ev.candleCount} candles` : ""}
                          </dd>
                        </div>
                      )}
                      {ev.decision.reason && (
                        <div>
                          <dt>Held because</dt>
                          <dd>{ev.decision.reason}</dd>
                        </div>
                      )}
                      {m.status === "resolved_yes" && (
                        <div>
                          <dt>Paid out</dt>
                          <dd>
                            {claims[m.market_pda]?.length
                              ? claims[m.market_pda]!.map((c, i) => (
                                  <span key={c.signature}>
                                    {i > 0 && " · "}
                                    {usd(c.usdc)} to {c.internal ? "Tripwire's keeper" : short(c.trader)}{" "}
                                    <a href={txUrl(c.signature)} target="_blank" rel="noreferrer">
                                      claim tx ↗
                                    </a>
                                  </span>
                                ))
                              : "not claimed yet"}
                          </dd>
                        </div>
                      )}
                      {ev.manualOverride && (
                        <div>
                          <dt>Manual override</dt>
                          <dd>{ev.manualOverride.reason}</dd>
                        </div>
                      )}
                    </>
                  )}
                </dl>
                <div className="evtop">
                  <span className="fine">
                    <a href={accountUrl(m.market_pda)} target="_blank" rel="noreferrer">
                      market ↗
                    </a>{" "}
                    ·{" "}
                    <a href={txUrl(m.create_sig)} target="_blank" rel="noreferrer">
                      created ↗
                    </a>
                    {m.resolve_sig && (
                      <>
                        {" "}
                        ·{" "}
                        <a href={txUrl(m.resolve_sig)} target="_blank" rel="noreferrer">
                          resolved on-chain ↗
                        </a>
                      </>
                    )}
                  </span>
                  {ev && (
                    <details>
                      <summary>full record</summary>
                      <pre>{JSON.stringify(ev, null, 2)}</pre>
                    </details>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
