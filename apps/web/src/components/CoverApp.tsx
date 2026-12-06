"use client";
// The cover screen. Layout borrows from Kalshi's short-duration crypto page
// (live price against target lines), Polymarket's market page (chart left,
// sticky trade ticket right) and Nexus Mutual's buy-cover flow (amount →
// premium → held covers).
import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError } from "@pm-amm/sdk";
import { distancePct, liquidationWithExtraMargin, priceVerdict, type Position } from "@tripwire/core";
import { CLUSTER, accountUrl, txUrl } from "@/lib/cluster";
import { costCap, maxPayout, orderForPayout, recommend } from "@/lib/cover";
import { marketsByPda, priceHistory, recentTrades, tradesBy, type MarketRow, type Trade } from "@/lib/data";
import { minOutput } from "@/lib/pm/pm-amm-helpers";
import { useTrader, type Trader } from "@/lib/useTrader";
import { useTripwire, type Rung } from "@/lib/useTripwire";
import { ago, short } from "./fmt";
import { PriceChart } from "./PriceChart";
import { SiteFooter, SiteHeader } from "./SiteHeader";
import { WalletChip } from "./WalletChip";
import { RequestBarrier } from "./RequestBarrier";
import { ImportPanel } from "./ImportPanel";
import type { ImportedPosition } from "@/app/api/import/phoenix/route";

const usd = (n: number, dp = 2) =>
  `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const pct = (p: number) => (p > 0 && p < 0.001 ? "<0.1%" : `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`);
const cents = (p: number) => `${Math.max(1, Math.round(p * 100))}¢`;
const SITE = "https://tripwire.baronal.xyz";
// Seeds each ladder and claims the seed back at settlement; not a user.
const KEEPER = "3aEcVD6osQAt9dPjSFHYZYzUpxbpXYqwK9KzZ3egqCmw";
const tweet = (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(SITE)}`;
const signedPct = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}%`;

function timeLeft(endTs: number) {
  const s = endTs - Math.floor(Date.now() / 1000);
  if (s <= 0) return "settling";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

function errorText(e: unknown): string {
  const mapped = mapAnchorError(e);
  if (mapped) return `${mapped.name}${mapped.msg ? `: ${mapped.msg}` : ""}`;
  return e instanceof Error ? e.message : String(e);
}

// Payout as a share of the collateral (or, for an imported position, the
// amount at risk). Cover returns that money; it doesn't cover fees, funding or
// slippage on the liquidation itself.
const COVER_LEVELS = [
  { label: "50%", f: 0.5 },
  { label: "100%", f: 1 },
] as const;

type Side = "long" | "short";

export function CoverApp() {
  const wallet = useTrader();
  const { spot, rungs, error, loaded, refresh } = useTripwire("SOL");

  const [side, setSide] = useState<Side>("long");
  const [entryText, setEntryText] = useState<string | null>(null);
  const [leverage, setLeverage] = useState(10);
  // Kept as text so a bad value stays visible and gets an explanation instead of silently becoming 0.
  const [collateralText, setCollateralText] = useState("50");
  const collateral = Number(collateralText);
  const [review, setReview] = useState(false);
  const [coverF, setCoverF] = useState<number | "max">(1);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string; sig?: string; share?: string } | null>(null);
  const [history, setHistory] = useState<{ ts: number; price: number }[]>([]);
  const [tab, setTab] = useState<"positions" | "activity" | "rules">("positions");
  const [imported, setImported] = useState<ImportedPosition | null>(null);

  const now = Math.floor(Date.now() / 1000);
  // Unlisted markets still show under "Your positions", never in the ladder.
  const listed = rungs.filter((r) => r.row.end_ts > now && r.row.listed !== false);
  const settleTs = listed.length ? Math.min(...listed.map((r) => r.row.end_ts)) : null;
  const openTs = listed.length ? Math.min(...listed.map((r) => r.row.open_ts)) : null;

  // Chart history: the last 24h (or since the ladder opened, if earlier), refreshed every minute.
  useEffect(() => {
    const dayAgo = Math.floor(Date.now() / 1000) - 24 * 3600;
    const from = Math.min(openTs ?? dayAgo, dayAgo);
    const load = () => priceHistory("SOL", from).then(setHistory).catch(() => {});
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), 60_000);
    return () => clearInterval(id);
  }, [openTs]);

  const entry = entryText !== null ? Number(entryText) : spot?.price ?? 0;
  const position: Position = { asset: "SOL", side, entryPrice: entry, leverage, collateralUsd: collateral };
  const rec = useMemo(() => (entry > 0 ? recommend(position, rungs, imported?.liquidation) : null), [entry, side, leverage, collateral, rungs, imported]); // eslint-disable-line react-hooks/exhaustive-deps

  // Until the user moves the slider, open on the highest leverage up to 10×
  // that the live ladder can cover. When spot drifts away from the day's
  // ladder, a 10× liquidation can sit closer than every barrier, and the
  // ticket would open on "you'd be liquidated first".
  const [levPicked, setLevPicked] = useState(false);
  useEffect(() => {
    if (levPicked || imported || !(entry > 0) || !rungs.length) return;
    const fits = (lev: number) => recommend({ ...position, leverage: lev }, rungs).kind !== "too-close";
    let lev = 10;
    while (lev > 2 && !fits(lev)) lev--;
    if (lev !== leverage) setLeverage(lev);
  }, [levPicked, imported, entry, side, collateral, rungs]); // eslint-disable-line react-hooks/exhaustive-deps

  const wantDir = side === "long" ? "down" : "up";
  const manual = picked ? listed.find((r) => r.row.market_pda === picked && r.buyable && r.row.direction === wantDir) ?? null : null;
  const chosen: Rung | null = manual ?? (rec?.kind === "rung" ? rec.rung : null);
  const liq = rec?.liq ?? null;

  // Pool depth: past this payout the order mostly buys slippage.
  const capacity = useMemo(
    () => (chosen?.account && chosen.poolPrice != null ? maxPayout(chosen.account, chosen.poolPrice, collateral) : null),
    [chosen, collateral],
  );
  const fullTooBig = capacity != null && collateral > capacity;
  const payout = coverF === "max" ? capacity ?? 0 : collateral * coverF;

  const order = useMemo(() => {
    if (!chosen?.account || !(payout > 0)) return null;
    try {
      return orderForPayout(chosen.account, payout, collateral);
    } catch {
      return null;
    }
  }, [chosen, collateral, payout]);
  // Until the user picks a size, cover defaults to 100%, or to the most the pool can
  // price when 100% is too big, so the ticket never opens on a disabled button.
  const [sizePicked, setSizePicked] = useState(false);
  useEffect(() => {
    if (sizePicked) return;
    if (fullTooBig && coverF === 1) setCoverF("max");
    else if (!fullTooBig && coverF === "max") setCoverF(1);
  }, [sizePicked, fullTooBig, coverF]);
  const overCap = !!order && chosen?.poolPrice != null && order.avgCost > costCap(chosen.poolPrice);
  // Liquidation far beyond the barrier: cover pays on a much smaller move.
  // The barrier sits between spot and liquidation, so any liquidation implies a touch.
  const paysFirst = !!chosen && liq != null && (chosen.row.direction === "down" ? chosen.row.barrier >= liq : chosen.row.barrier <= liq);
  const farLiq = !!chosen && liq != null && spot != null && Math.abs(distancePct(spot.price, liq)) > 2.5 * Math.abs(distancePct(spot.price, chosen.row.barrier));

  // The obvious alternative: put the premium into the position as extra margin.
  const notional = imported ? imported.notionalUsd : collateral * leverage;
  const marginAlt =
    order && liq != null && entry > 0 && notional > 0 ? liquidationWithExtraMargin(liq, entry, notional, side, order.premium) : null;

  // Average cost split into the pool's current price, the fee, and the
  // price impact of this order's size, so the ladder's ¢ and the quote reconcile.
  const cost = useMemo(() => {
    if (!order || chosen?.poolPrice == null || !(order.shares > 0)) return null;
    const c = (x: number) => Math.round(x * 1000) / 10;
    const fee = order.quote.fee / 1_000_000 / order.shares;
    const pool = c(chosen.poolPrice);
    const feeC = c(fee);
    return { pool, fee: feeC, impact: Math.max(0, Math.round((c(order.avgCost) - pool - feeC) * 10) / 10) };
  }, [order, chosen]);
  const canAfford = !!order && !!wallet.balances && wallet.balances.usdc >= order.premium;
  const verdict = chosen?.poolPrice != null && chosen.fairPrice != null ? priceVerdict(chosen.poolPrice, chosen.fairPrice) : null;
  const inputError = !(entry > 0)
    ? "Enter an entry price above $0 to estimate your liquidation."
    : !Number.isFinite(collateral) || collateral <= 0
      ? "Enter collateral above $0 (numbers only) to price cover."
      : null;

  // Any change to what's being bought sends the user back to the ticket.
  useEffect(() => setReview(false), [chosen?.row.market_pda, payout, side]);

  const applyImport = (p: ImportedPosition) => {
    // Cross-margin venue: the money at risk is the loss between entry and
    // Phoenix's liquidation price, not a per-position collateral figure.
    const loss = p.liquidation ? Math.abs(p.liquidation - p.entry) / p.entry * p.notionalUsd : p.marginUsd;
    setImported(p);
    setCoverF(1);
    setSide(p.side);
    setEntryText(p.entry.toFixed(2));
    setCollateralText(String(Math.max(1, Math.round(loss))));
    setLevPicked(true);
    setLeverage(Math.min(50, Math.max(2, Math.round(p.notionalUsd / Math.max(loss, 1)))));
    setPicked(null);
    setNotice(null);
  };
  const clearImport = () => setImported(null);

  const pick = (r: Rung) => {
    setSide(r.row.direction === "down" ? "long" : "short");
    setPicked(r.row.market_pda);
    setNotice(null);
    document.getElementById("ticket")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const buy = useCallback(async () => {
    if (!wallet.client || !chosen || !order) return;
    setReview(false);
    setBusy(true);
    setNotice(null);
    try {
      const sig = await wallet.client.send.swap(new PublicKey(chosen.row.market_pda), "usdcToYes", order.amountIn, minOutput(order.quote, 100));
      setNotice({
        kind: "ok",
        text: `Covered: ${order.shares.toFixed(2)} YES for ${usd(order.premium)}.`,
        sig,
        share: tweet(
          `Bought liquidation cover for a SOL ${side} on Tripwire (devnet): ${usd(order.premium)} pays ${usd(order.shares, 0)} at expiry if SOL touches ${usd(chosen.row.barrier)} before ${new Date(chosen.row.end_ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}. Settled by Pyth, on PREDICT's pm-AMM.`,
        ),
      });
      setTab("positions");
      await Promise.all([wallet.refresh(), refresh()]);
    } catch (e) {
      setNotice({ kind: "err", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }, [wallet, chosen, order, refresh]);

  const spotAge = spot ? now - spot.ts : null;

  return (
    <div className="page">
      <SiteHeader>
        <WalletChip wallet={wallet} />
      </SiteHeader>

      <main className="wrap stack">
        <section className="pagehead tight">
          <p className="eyebrow">Liquidation cover for Solana perps</p>
          <h1>
            {liq && entry > 0 ? (
              <>
                {imported ? `Your Phoenix SOL ${side}` : `A ${leverage}× SOL ${side} from ${usd(entry)}`} liquidates at <em>{usd(liq)}</em>.
                {order && chosen && !overCap ? (
                  <>
                    {" "}
                    Cover {coverF === "max" ? "what this pool can price" : "it"} for <em>{usd(order.premium)}</em>.
                  </>
                ) : null}
              </>
            ) : (
              <>Set a tripwire at your liquidation price.</>
            )}
          </h1>
          {order && marginAlt != null && liq != null && chosen && !overCap && (
            <p className="sub vs">
              The same {usd(order.premium)} as extra margin would only move your liquidation from {usd(liq)} to {usd(marginAlt)}. As cover, it pays{" "}
              {usd(order.shares, 0)} if SOL touches {usd(chosen.row.barrier)}.
            </p>
          )}
          <p className="sub">
            Tripwire doesn't stop a liquidation. It pays you when one would happen: if Pyth's SOL price touches your barrier before expiry, each share
            pays $1 at the 16:00 UTC settlement. If it doesn't, you lose only the premium.
          </p>
          <p className="headlinks">
            <a href="/tripwire-demo.mp4" target="_blank" rel="noreferrer">
              ▶ Watch the 2:16 demo
            </a>
            <a href="#how">How it works</a>
            <a href="/evidence">Settlement evidence</a>
          </p>
          <p className="note proof">
            Paid out on-chain: an outside trader paid {usd(54.87)} for cover on SOL ≤ {usd(68.78)}. Pyth touched it on Dec 3, and he claimed{" "}
            <strong>{usd(286.99)}</strong> from his own wallet.{" "}
            <a href={PROOF_CLAIM} target="_blank" rel="noreferrer">
              Claim tx ↗
            </a>{" "}
            · <a href="/evidence">Pyth evidence</a>
          </p>
        </section>

        <section className="statstrip">
          <div>
            <span>SOL · Pyth</span>
            <strong>{spot ? usd(spot.price) : "—"}</strong>
            <small>{spotAge !== null ? `updated ${spotAge}s ago` : ""}</small>
          </div>
          <div>
            <span>Settles in</span>
            <strong>{settleTs ? timeLeft(settleTs) : "—"}</strong>
            <small>{settleTs ? `${new Date(settleTs * 1000).toUTCString().slice(5, 22)} UTC` : "next ladder after 16:00 UTC"}</small>
          </div>
          <div>
            <span>Barriers live</span>
            <strong>{listed.length}</strong>
            <small>
              {listed.filter((r) => r.row.direction === "down").length} crash · {listed.filter((r) => r.row.direction === "up").length} pump
            </small>
          </div>
          <div>
            <span>{imported ? "Phoenix liquidation" : "Liquidation (est.)"}</span>
            <strong className={liq ? "red" : ""}>{liq ? usd(liq) : "—"}</strong>
            <small>{liq && spot ? `${signedPct(distancePct(spot.price, liq))} from spot` : "enter a position"}</small>
          </div>
        </section>

        <section className="trade">
          <div className="tradeleft">
            <div className="card flush chartcard">
              <PriceChart history={history} spot={spot?.price ?? null} rungs={listed} liq={liq} chosen={chosen?.row.market_pda ?? null} onPick={pick} />
            </div>
            <Ladder rungs={listed} spot={spot?.price ?? null} liq={liq} side={side} size={payout > 0 ? payout : null} collateral={collateral} chosen={chosen?.row.market_pda ?? null} onPick={pick} loaded={loaded}>
              <RequestBarrier spot={spot?.price ?? null} wallet={wallet.publicKey ? wallet.publicKey.toBase58() : null} />
            </Ladder>
            {error && <p className="warn">{error}</p>}
          </div>

          <aside className="ticket card accent" id="ticket">
            <div className="seg big">
              <button className={side === "long" ? "on" : ""} onClick={() => (setSide("long"), setPicked(null), clearImport())}>
                Cover a long
              </button>
              <button className={side === "short" ? "on" : ""} onClick={() => (setSide("short"), setPicked(null), clearImport())}>
                Cover a short
              </button>
            </div>

            {imported ? (
              <div className="imported">
                <span>
                  <span className="dotp" /> Phoenix {imported.symbol} {imported.side} · ${Math.round(imported.notionalUsd).toLocaleString()} · liq{" "}
                  <strong>{usd(imported.liquidation ?? 0)}</strong>
                </span>
                <button className="link" onClick={clearImport}>
                  clear
                </button>
              </div>
            ) : (
              <ImportPanel defaultWallet={wallet.kind === "wallet" && wallet.publicKey ? wallet.publicKey.toBase58() : null} onPick={applyImport} />
            )}

            <div className="row2">
              <div className="field">
                <div className="labelrow">
                  <label htmlFor="entry">
                    Entry price (USD) {spot && entryText === null && <span className="muted">· live</span>}
                  </label>
                  {entryText !== null && (
                    <button className="link" onClick={() => (setEntryText(null), clearImport())}>
                      use spot
                    </button>
                  )}
                </div>
                <input
                  id="entry"
                  inputMode="decimal"
                  aria-invalid={!(entry > 0)}
                  value={entryText ?? (spot ? spot.price.toFixed(2) : "")}
                  onChange={(e) => (setEntryText(e.target.value), clearImport())}
                />
              </div>
              <div className="field">
                <label htmlFor="col">{imported ? "At risk (USD)" : "Collateral (USD)"}</label>
                <input
                  id="col"
                  inputMode="decimal"
                  aria-invalid={!(collateral > 0)}
                  value={collateralText}
                  onChange={(e) => setCollateralText(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="lev">
                Leverage <strong>{leverage}×</strong>
                {liq && <span className="muted"> · liquidates at {usd(liq)}{imported ? " (Phoenix)" : ""}</span>}
              </label>
              <input
                id="lev"
                type="range"
                min={2}
                max={50}
                value={leverage}
                aria-valuetext={`${leverage} times`}
                onChange={(e) => (setLevPicked(true), setLeverage(Number(e.target.value)), clearImport())}
              />
            </div>

            <hr />

            {!loaded ? (
              <p className="muted">Loading markets…</p>
            ) : inputError ? (
              <p className="warn" role="alert">
                {inputError}
              </p>
            ) : rec?.kind === "none" && !manual ? (
              <p className="muted">{rec.reason}</p>
            ) : rec?.kind === "too-close" && !manual ? (
              <p className="warn">
                Your liquidation ({usd(rec.liq)}) is closer than the nearest barrier ({usd(rec.nearest.row.barrier)}), so you'd be liquidated before cover
                triggers. Lower your leverage, or pick a barrier on the chart as partial protection.
              </p>
            ) : rec?.kind === "overpriced" && !manual ? (
              <p className="note">
                No default pick: {usd(rec.nearest.row.barrier)} trades at {pct(rec.nearest.poolPrice ?? 0)} vs a {pct(rec.nearest.fairPrice ?? 0)} model. You
                can still pick it on the ladder, or wait for the next ladder at 16:10 UTC.
              </p>
            ) : chosen && order ? (
              <>
                <div className="q">
                  Will SOL touch <strong>{usd(chosen.row.barrier)}</strong> by {new Date(chosen.row.end_ts * 1000).toUTCString().slice(17, 22)} UTC{" "}
                  {new Date(chosen.row.end_ts * 1000).toUTCString().slice(5, 11)}?
                  <div className="muted sm">
                    {spot && signedPct(distancePct(spot.price, chosen.row.barrier))} from spot ·{" "}
                    {manual ? "your pick" : rec?.kind === "rung" && rec.skipped ? "best-priced barrier before your liquidation" : "nearest barrier before your liquidation"}
                  </div>
                </div>
                {!manual && rec?.kind === "rung" && rec.skipped && (
                  <p className="muted sm">
                    Skipped {usd(rec.skipped.row.barrier)}: its pool trades at {pct(rec.skipped.poolPrice ?? 0)} against a {pct(rec.skipped.fairPrice ?? 0)} model.
                    You can still pick it on the ladder.
                  </p>
                )}

                <div className="field" role="group" aria-labelledby="payout-label">
                  <span className="flabel" id="payout-label">Payout if touched, as a share of your {imported ? "amount at risk" : "collateral"}</span>
                  <div className="seg">
                    {COVER_LEVELS.map((c) => (
                      <button key={c.f} className={coverF === c.f ? "on" : ""} onClick={() => (setCoverF(c.f), setSizePicked(true))}>
                        {c.label} · {usd(collateral * c.f, 0)}
                      </button>
                    ))}
                    {fullTooBig && capacity! > 0 && (
                      <button className={coverF === "max" ? "on" : ""} onClick={() => (setCoverF("max"), setSizePicked(true))}>
                        Max · {usd(capacity!, 0)}
                      </button>
                    )}
                  </div>
                </div>
                {fullTooBig && (
                  <p className={coverF === "max" ? "note sm" : "warn sm"}>
                    {coverF === "max"
                      ? `Sized to ${usd(capacity ?? 0, 0)}, the most this pool prices sensibly. Larger cover would mostly pay for slippage.`
                      : `Too big for this pool. Up to ${usd(capacity ?? 0, 0)} of payout prices sensibly; past that you'd mostly pay for slippage.`}
                  </p>
                )}
                {farLiq && (
                  <p className="muted sm">
                    Your liquidation ({usd(liq!)}) is far beyond this barrier. Cover pays on a {Math.abs(distancePct(spot!.price, chosen.row.barrier)).toFixed(0)}%
                    move, well before you'd be liquidated.
                  </p>
                )}

                <dl className="lines">
                  <div>
                    <dt>Premium</dt>
                    <dd>{usd(order.premium)}</dd>
                  </div>
                  <div>
                    <dt>Average price per $1 payout</dt>
                    <dd>{cents(order.avgCost)}</dd>
                  </div>
                  {cost && (
                    <div className="breakdown">
                      <dt>How it adds up</dt>
                      <dd>
                        {cost.pool}¢ pool + {cost.fee}¢ fee + {cost.impact}¢ size
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Market vs model</dt>
                    <dd>
                      {chosen.poolPrice != null ? pct(chosen.poolPrice) : "—"} / {chosen.fairPrice != null ? pct(chosen.fairPrice) : "—"}{" "}
                      {verdict && <span className={`pill ${verdict}`}>{verdict}</span>}
                    </dd>
                  </div>
                </dl>
                {verdict === "expensive" && (
                  <p className="note sm">
                    Priced above the model. Pool prices only move on trades, so earlier buys keep it high while the model's odds fall toward expiry.
                  </p>
                )}

                <div className="outcomes">
                  <div className="out bad">
                    <span>{paysFirst ? "If you're liquidated" : "Touched & liquidated"}</span>
                    <strong>{usd(order.ifTouched)}</strong>
                    <small>vs {usd(-collateral)} uncovered</small>
                  </div>
                  <div className="out">
                    <span>Never touched</span>
                    <strong>{usd(order.ifNotTouched)}</strong>
                    <small>premium only</small>
                  </div>
                </div>
                {paysFirst && (
                  <p className="muted sm">
                    Liquidation means SOL passed {usd(chosen.row.barrier)} first, so cover always pays then. If SOL touches {usd(chosen.row.barrier)} and you're
                    not liquidated, you keep the payout: +{usd(order.shares - order.premium)} net.
                  </p>
                )}

                {review ? (
                  <div className="review" role="group" aria-labelledby="review-title">
                    <strong id="review-title">Check before you sign</strong>
                    <ul>
                      <li>
                        You pay <strong>{usd(order.premium)}</strong> {CLUSTER.usdcSymbol} now from {wallet.kind === "wallet" ? "your wallet" : "the Play wallet"}, for{" "}
                        {order.shares.toFixed(2)} YES shares.
                      </li>
                      <li>
                        If SOL {chosen.row.direction === "down" ? "falls to" : "rises to"} {usd(chosen.row.barrier)} before{" "}
                        {new Date(chosen.row.end_ts * 1000).toUTCString().slice(5, 22)} UTC, you claim <strong>{usd(order.shares)}</strong> after settlement.
                      </li>
                      <li>If it never touches, the {usd(order.premium)} is gone.</li>
                      <li>This doesn't close or protect your perp position. It pays at expiry, not at the touch.</li>
                    </ul>
                    <div className="row2">
                      <button className="ghost" onClick={() => setReview(false)}>
                        Back
                      </button>
                      <button className="cta" disabled={busy} onClick={buy}>
                        Confirm &amp; sign · {usd(order.premium)}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button className="cta" disabled={busy || wallet.status !== "ready" || !canAfford || overCap} onClick={() => setReview(true)}>
                    {busy
                      ? "Buying cover…"
                      : wallet.status !== "ready"
                        ? "Setting up wallet…"
                        : overCap
                          ? "Too large for this pool"
                          : !canAfford
                            ? `Not enough ${CLUSTER.usdcSymbol}`
                            : `Review cover · ${usd(order.premium)}`}
                  </button>
                )}
                <p className="fine">
                  Pool = the price of the next $1 of cover. Size = how much this order moves the pool as it buys. The quote already includes both and
                  pm-AMM's 2% fee; if the pool moves more than 1% before you sign, the trade fails instead of filling worse. Nothing is signed until you
                  confirm.
                </p>
              </>
            ) : chosen ? (
              <p className="muted">This pool can't price that much cover right now. Try 50%, or a different barrier.</p>
            ) : (
              <p className="muted">Pick a barrier on the chart or the ladder.</p>
            )}
            {notice && (
              <p className={notice.kind === "ok" ? "ok" : "warn"}>
                {notice.text}{" "}
                {notice.sig && (
                  <a href={txUrl(notice.sig)} target="_blank" rel="noreferrer">
                    View transaction ↗
                  </a>
                )}
                {notice.share && (
                  <>
                    {" · "}
                    <a href={notice.share} target="_blank" rel="noreferrer">
                      Share on X ↗
                    </a>
                  </>
                )}
              </p>
            )}
            <p className="fine">
              {imported
                ? "Liquidation price from Phoenix. At risk = loss between entry and liquidation on this position."
                : "Estimated liquidation: isolated margin, 1% maintenance, fees and funding ignored."}{" "}
              Cover settles on Pyth's SOL/USD, not your exchange's mark price, so near the barrier the two can briefly disagree. It returns collateral, not
              fees, funding or slippage.
            </p>
          </aside>
        </section>

        <section className="card">
          <div className="tabs" role="tablist">
            {(["positions", "activity", "rules"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                {t === "positions" ? "Positions" : t === "activity" ? "Activity" : "Rules"}
              </button>
            ))}
          </div>
          {tab === "positions" && <Positions wallet={wallet} rungs={rungs} onChange={refresh} />}
          {tab === "activity" && <Activity rungs={rungs} />}
          {tab === "rules" && <Rules />}
        </section>

        <section className="how" id="how">
          <div className="step">
            <span className="num">01</span>
            <h3>Enter your position</h3>
            <p>Long or short, entry, leverage and collateral. Tripwire estimates your liquidation price and what you'd lose.</p>
          </div>
          <div className="step">
            <span className="num">02</span>
            <h3>Review, then sign</h3>
            <p>Tripwire picks the best-priced barrier your price must cross before liquidation. A review step shows the premium and both outcomes before anything is signed.</p>
          </div>
          <div className="step">
            <span className="num">03</span>
            <h3>Settled by Pyth</h3>
            <p>Pyth's on-chain SOL price is read every minute. A touch closes the market to new cover; the keeper resolves at 16:00 UTC, publishes the evidence, and YES holders claim.</p>
          </div>
          <div className="step">
            <span className="num">?</span>
            <h3>Why not just lower leverage?</h3>
            <p>Lower leverage shrinks every trade, every day. Cover keeps your full size and caps the loss for one window you pick, like a CPI print or FOMC, and you pay only for that window. It pays back after a liquidation. It doesn't prevent one.</p>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

// The first outside payout (Dec 3 touch, claimed Dec 4). Devnet, whatever cluster the app runs on.
const PROOF_CLAIM =
  "https://solscan.io/tx/5pFAgFxD4iT5aopay29EsjWqPD6KQ44K3T6MtPNmTtfQ4Zr93qDwtYtNabN15UaAL9pb9LpktrtUpCX84K8S9qck?cluster=devnet";

function oddsText(rungs: Rung[]): string {
  const day = new Date(Math.min(...rungs.map((r) => r.row.end_ts)) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const line = (r: Rung) => `${r.row.direction === "down" ? "Long cover, SOL ≤" : "Short cover, SOL ≥"} ${usd(r.row.barrier)}: ${r.poolPrice != null ? cents(r.poolPrice) : "—"} per $1`;
  const up = rungs.filter((r) => r.row.direction === "up").sort((a, b) => a.row.barrier - b.row.barrier);
  const down = rungs.filter((r) => r.row.direction === "down").sort((a, b) => b.row.barrier - a.row.barrier);
  return [`What liquidation cover costs on SOL until ${day}, 16:00 UTC (live pm-AMM pools, devnet):`, ...up.slice(0, 2).map(line), ...down.slice(0, 2).map(line), "", "Pays at expiry if Pyth's price touches the barrier. Doesn't stop liquidation."].join("\n");
}

/** Kalshi-style ladder: pump barriers above, the live price, crash barriers below. */
function Ladder(props: {
  rungs: Rung[];
  spot: number | null;
  liq: number | null;
  side: Side;
  chosen: string | null;
  onPick: (r: Rung) => void;
  loaded: boolean;
  /** Payout the user is sizing for; rung buttons quote the average price at this size. */
  size: number | null;
  collateral: number;
  children?: React.ReactNode;
}) {
  const { rungs, spot, liq, side, chosen, onPick, loaded, size, collateral } = props;
  // Average price per $1 at the user's size; null when the pool can't fill it under the cap.
  const sized = (r: Rung): number | null => {
    if (!size || !r.account || r.poolPrice == null) return null;
    try {
      const o = orderForPayout(r.account, size, collateral);
      return o.avgCost <= costCap(r.poolPrice) ? o.avgCost : null;
    } catch {
      return null;
    }
  };
  const up = rungs.filter((r) => r.row.direction === "up").sort((a, b) => b.row.barrier - a.row.barrier);
  const down = rungs.filter((r) => r.row.direction === "down").sort((a, b) => b.row.barrier - a.row.barrier);
  const verdictOf = (r: Rung) => {
    const avg = sized(r) ?? r.poolPrice;
    return avg != null && r.fairPrice != null ? priceVerdict(avg, r.fairPrice) : null;
  };
  const row = (r: Rung) => {
    const covers = liq != null && (side === "long" ? r.row.direction === "down" && r.row.barrier >= liq : r.row.direction === "up" && r.row.barrier <= liq);
    return (
      <div key={r.row.market_pda} className={`rung ${chosen === r.row.market_pda ? "on" : ""} ${r.buyable ? "" : "off"}`}>
        <div className="rb">
          <strong>{usd(r.row.barrier)}</strong>
          <span className="muted">
            {spot ? signedPct(distancePct(spot, r.row.barrier)) : ""}
            {!r.touched && r.buyable && size != null && sized(r) == null ? (
              <span className="over"> · too thin for your size</span>
            ) : (
              verdictOf(r) === "expensive" && <span className="over"> · overpriced</span>
            )}
          </span>
        </div>
        <div className="rbar" title={r.touched ? "Touched: YES pays $1 at expiry" : "Model chance SOL touches this barrier before expiry"}>
          <i style={{ width: `${r.touched ? 100 : Math.min(100, (r.fairPrice ?? 0) * 100)}%` }} />
          <span>{r.touched ? "hit" : r.fairPrice != null ? pct(r.fairPrice) : "—"}</span>
        </div>
        <div className="rm muted" title={r.touched ? "Closed to new buys after the touch" : "What the pm-AMM pool charges right now"}>
          {r.touched ? "closed" : `pool ${r.poolPrice != null ? pct(r.poolPrice) : "—"}`}
        </div>
        <div className="ra">
          {r.touched ? (
            <span className="pill touched">touched</span>
          ) : (
            <button className={`chip-btn ${covers ? "hot" : ""}`} disabled={!r.buyable} onClick={() => onPick(r)}>
              {(() => {
                const avg = sized(r);
                return avg != null ? `Cover at ${cents(avg)}` : `Cover from ${r.poolPrice != null ? cents(r.poolPrice) : "—"}`;
              })()}
            </button>
          )}
        </div>
      </div>
    );
  };
  return (
    <div className="card laddercard">
      <div className="cardhead">
        <h2>Cover ladder</h2>
        <span className="muted">
          Bar: model chance SOL touches each barrier before expiry. Button: what the pool charges.{" "}
          {rungs.some((r) => !r.touched && verdictOf(r) === "expensive") ? "Overpriced: your average price is over 3¢ and 15% above the model; our market maker pulls pools back every 10 minutes. " : ""}
          {size ? `Prices are per $1 of payout for your ${usd(size, 0)} of cover.` : ""}
          {size && rungs.some((r) => !r.touched && r.buyable && sized(r) == null) ? ' "From" means small sizes only: that pool is too thin for yours.' : ""}{" "}
          {rungs.length > 0 && (
            <a href={tweet(oddsText(rungs))} target="_blank" rel="noreferrer">
              Share odds ↗
            </a>
          )}
        </span>
      </div>
      {loaded && !rungs.length && <p className="muted">No live markets yet. The next ladder opens after 16:00 UTC.</p>}
      {!!rungs.length && (
        <div className="rungs">
          {up.length > 0 && <div className="rlabel">Pump · covers shorts</div>}
          {up.map(row)}
          <div className="rnow">
            <span>SOL now</span>
            <strong>{spot ? usd(spot) : "—"}</strong>
          </div>
          {down.length > 0 && <div className="rlabel">Crash · covers longs</div>}
          {down.map(row)}
        </div>
      )}
      {props.children}
    </div>
  );
}

type Wallet = Trader;

interface Holding {
  rung: Rung;
  yes: number;
  paid: number | null;
}

/** One market this wallet traded, from the indexed `trades` table. Survives expiry and claims. */
interface HistoryRow {
  market: MarketRow | null;
  pda: string;
  paid: number;
  sold: number;
  claimed: number;
  lastTs: number;
  lastSig: string;
}

function buildHistory(mine: Trade[], markets: MarketRow[]): HistoryRow[] {
  const byPda = new Map(markets.map((m) => [m.market_pda, m]));
  const rows = new Map<string, HistoryRow>();
  for (const t of mine) {
    const r = rows.get(t.market_pda) ?? { market: byPda.get(t.market_pda) ?? null, pda: t.market_pda, paid: 0, sold: 0, claimed: 0, lastTs: 0, lastSig: t.signature };
    if (t.kind === "buy") r.paid += t.usdc;
    else if (t.kind === "sell") r.sold += t.usdc;
    else r.claimed += t.usdc;
    if (t.ts >= r.lastTs) {
      r.lastTs = t.ts;
      r.lastSig = t.signature;
    }
    rows.set(t.market_pda, r);
  }
  return [...rows.values()].sort((a, b) => b.lastTs - a.lastTs);
}

function outcomeText(m: MarketRow | null): string {
  if (!m) return "—";
  switch (m.status) {
    case "resolved_yes":
      return "touched: paid out";
    case "resolved_no":
      return "not touched: expired";
    case "touched":
      return "touched: pays at expiry";
    case "held":
      return "held for review";
    default:
      return m.end_ts * 1000 > Date.now() ? `active · ${timeLeft(m.end_ts)}` : "awaiting settlement";
  }
}

function Positions({ wallet, rungs, onChange }: { wallet: Wallet; rungs: Rung[]; onChange: () => void }) {
  const [holdings, setHoldings] = useState<Holding[] | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const owner = wallet.publicKey;

  const load = useCallback(async () => {
    if (!owner || !wallet.client) return;
    const withAcct = rungs.filter((r) => r.account);
    const atas = withAcct.map((r) => getAssociatedTokenAddressSync(r.account!.yesMint, owner));
    const [infos, mine] = await Promise.all([
      atas.length ? wallet.connection.getMultipleParsedAccounts(atas) : Promise.resolve({ value: [] as unknown[] }),
      tradesBy(owner.toBase58()).catch(() => [] as Trade[]),
    ]);
    const markets = await marketsByPda([...new Set(mine.map((t) => t.market_pda))]).catch(() => [] as MarketRow[]);
    setHistory(buildHistory(mine, markets));
    const out: Holding[] = [];
    (infos.value as ({ data?: unknown } | null)[]).forEach((info, i) => {
      const data = info?.data as { parsed?: { info?: { tokenAmount?: { uiAmount?: number } } } } | undefined;
      const yes = data?.parsed?.info?.tokenAmount?.uiAmount ?? 0;
      if (yes <= 0) return;
      const pda = withAcct[i]!.row.market_pda;
      const buys = mine.filter((t) => t.market_pda === pda && t.kind === "buy");
      out.push({ rung: withAcct[i]!, yes, paid: buys.length ? buys.reduce((s, t) => s + t.usdc, 0) : null });
    });
    setHoldings(out);
  }, [owner, wallet.client, wallet.connection, rungs]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const claim = async (h: Holding) => {
    if (!wallet.client) return;
    setBusy(h.rung.row.market_pda);
    setMsg(null);
    try {
      await wallet.client.send.claimWinnings(new PublicKey(h.rung.row.market_pda));
      await Promise.all([wallet.refresh(), load()]);
      onChange();
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (!holdings) return <p className="muted">Loading your cover…</p>;
  const burnerNote =
    wallet.kind === "burner" ? (
      <p className="fine">Play wallet: saved in this browser only. For the same cover everywhere, connect Phantom or Solflare.</p>
    ) : null;
  const historyTable = history.length ? (
    <>
      <h3 className="subhead">History</h3>
      <table className="ladder">
        <thead>
          <tr>
            <th>Cover</th>
            <th>Paid</th>
            <th>Outcome</th>
            <th>Claimed</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {history.map((h) => (
            <tr key={h.pda}>
              <td>
                {h.market
                  ? `SOL ${h.market.direction === "down" ? "≤" : "≥"} ${usd(h.market.barrier)} · ${new Date(h.market.end_ts * 1000).toUTCString().slice(5, 11)}`
                  : short(h.pda)}
              </td>
              <td>
                {usd(h.paid)}
                {h.sold > 0 && <span className="muted"> (sold {usd(h.sold)})</span>}
              </td>
              <td className="muted">{outcomeText(h.market)}</td>
              <td>{h.claimed > 0 ? usd(h.claimed) : <span className="muted">—</span>}</td>
              <td>
                <a href={txUrl(h.lastSig)} target="_blank" rel="noreferrer">
                  tx ↗
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fine">From indexed trades, updated every 10 minutes.</p>
    </>
  ) : null;
  if (!holdings.length)
    return (
      <div className="scroll">
        <p className="muted">No open cover. Your positions show here after you buy, with what you paid and what each pays out.</p>
        {historyTable}
        {burnerNote}
      </div>
    );
  return (
    <div className="scroll">
      <table className="ladder">
        <thead>
          <tr>
            <th>Cover</th>
            <th>Pays if touched</th>
            <th>Premium paid</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {holdings.map((h) => {
            const s = h.rung.state;
            const status =
              s?.winner === "yes" ? "paid out: claim" : s?.winner === "no" ? "expired, not touched" : h.rung.touched ? "touched: pays at expiry" : `active · ${timeLeft(h.rung.row.end_ts)}`;
            return (
              <tr key={h.rung.row.market_pda}>
                <td>
                  SOL {h.rung.row.direction === "down" ? "≤" : "≥"} {usd(h.rung.row.barrier)} · {new Date(h.rung.row.end_ts * 1000).toUTCString().slice(5, 11)}
                </td>
                <td>{usd(h.yes)}</td>
                <td>{h.paid != null ? usd(h.paid) : <span className="muted">indexing…</span>}</td>
                <td className={h.rung.touched ? "" : "muted"}>{status}</td>
                <td>
                  {s?.winner === "yes" && (
                    <button className="small" disabled={busy === h.rung.row.market_pda} onClick={() => claim(h)}>
                      {busy === h.rung.row.market_pda ? "Claiming…" : `Claim ${usd(h.yes)}`}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {msg && <p className="warn">{msg}</p>}
      {historyTable}
      {burnerNote}
      {owner && (
        <p className="fine">
          <a href={accountUrl(owner.toBase58())} target="_blank" rel="noreferrer">
            Wallet {short(owner.toBase58())} on Solscan ↗
          </a>
        </p>
      )}
    </div>
  );
}

function Activity({ rungs }: { rungs: Rung[] }) {
  const [trades, setTrades] = useState<Trade[] | null>(null);
  useEffect(() => {
    recentTrades(20, true).then(setTrades).catch(() => setTrades([]));
  }, []);
  const byPda = new Map(rungs.map((r) => [r.row.market_pda, r.row]));
  if (!trades) return <p className="muted">Loading…</p>;
  if (!trades.length) return <p className="muted">No trades yet.</p>;
  return (
    <div className="scroll">
      <table className="ladder">
        <tbody>
          {trades.map((t) => {
            const m = byPda.get(t.market_pda);
            return (
              <tr key={t.signature}>
                <td className="muted">{ago(t.ts)}</td>
                <td>
                  {short(t.trader)}
                  {t.trader === KEEPER ? <span className="tag"> keeper</span> : t.internal && <span className="tag"> team test</span>}
                </td>
                <td>{t.kind === "claim" ? "claimed" : `${t.kind === "buy" ? "bought" : "sold"} cover`}</td>
                <td>{m ? `SOL ${m.direction === "down" ? "≤" : "≥"} ${usd(m.barrier)}` : short(t.market_pda)}</td>
                <td>{usd(t.usdc)}</td>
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
      <p className="fine">
        "Keeper" is Tripwire's settlement wallet reclaiming pool seed; "team test" marks our own test wallets. Stats count outside traders only. <a href="/stats">All stats →</a>
      </p>
    </div>
  );
}

function Rules() {
  return (
    <ul className="rules">
      <li>
        <strong>YES</strong> if any Pyth SOL/USD sample during the window is at or beyond the barrier (at or below for crash barriers, at or above for pump
        barriers). <strong>NO</strong> if the window ends untouched and an exchange cross-check agrees.
      </li>
      <li>
        <strong>Pays at expiry, not instantly.</strong> pm-AMM markets resolve after they end, so a morning touch pays at the 16:00 UTC settlement. Buying
        stops in the app the minute a barrier is touched.
      </li>
      <li>
        <strong>Doesn't stop liquidation.</strong> It pays you when liquidation-level prices happen.
      </li>
      <li>
        <strong>Trusted resolver.</strong> On pm-AMM the market creator resolves. Tripwire's keeper does, and publishes the evidence for every decision.
      </li>
      <li>
        <strong>One-minute samples.</strong> A wick between two samples can be missed; if the exchange cross-check saw it, the market is held, not settled.
      </li>
      <li>
        <a href="/evidence">Resolution evidence →</a> ·{" "}
        <a href="https://github.com/0xBaqi/tripwire/blob/main/docs/RESOLUTION.md" target="_blank" rel="noreferrer">
          Full rule ↗
        </a>
      </li>
    </ul>
  );
}
