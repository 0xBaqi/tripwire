"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError } from "@pm-amm/sdk";
import { distancePct, priceVerdict, type Position } from "@tripwire/core";
import { CLUSTER, accountUrl, txUrl } from "@/lib/cluster";
import { orderForPayout, recommend } from "@/lib/cover";
import { minOutput } from "@/lib/pm/pm-amm-helpers";
import { useTrader, type Trader } from "@/lib/useTrader";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useTripwire, type Rung } from "@/lib/useTripwire";
import { Logo, TripLine } from "./Logo";

const usd = (n: number, dp = 2) =>
  `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const pct = (p: number) => `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`;
const signedPct = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}%`;

function timeLeft(endTs: number) {
  const s = endTs - Math.floor(Date.now() / 1000);
  if (s <= 0) return "expired";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

function errorText(e: unknown): string {
  const mapped = mapAnchorError(e);
  if (mapped) return `${mapped.name}${mapped.msg ? `: ${mapped.msg}` : ""}`;
  return e instanceof Error ? e.message : String(e);
}

const COVER_LEVELS = [
  { label: "Half", f: 0.5 },
  { label: "Full", f: 1 },
] as const;

export function CoverApp() {
  const wallet = useTrader();
  const { spot, rungs, error, loaded, refresh } = useTripwire("SOL");

  // Position inputs. Entry follows spot until the user edits it.
  const [entryText, setEntryText] = useState<string | null>(null);
  const [side, setSide] = useState<"long" | "short">("long");
  const [leverage, setLeverage] = useState(10);
  const [collateral, setCollateral] = useState(50);
  const [coverF, setCoverF] = useState<number>(1);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string; sig?: string } | null>(null);

  const entry = entryText !== null ? Number(entryText) : spot?.price ?? 0;
  const position: Position = { asset: "SOL", side, entryPrice: entry, leverage, collateralUsd: collateral };
  const rec = useMemo(() => (entry > 0 ? recommend(position, rungs) : null), [entry, side, leverage, collateral, rungs]); // eslint-disable-line react-hooks/exhaustive-deps

  const wantDir = side === "long" ? "down" : "up";
  const manual = picked ? rungs.find((r) => r.row.market_pda === picked && r.buyable && r.row.direction === wantDir) ?? null : null;
  const chosen: Rung | null = manual ?? (rec?.kind === "rung" ? rec.rung : null);
  const liq = rec?.liq ?? null;

  const order = useMemo(() => {
    if (!chosen?.account) return null;
    try {
      return orderForPayout(chosen.account, collateral * coverF, collateral);
    } catch {
      return null;
    }
  }, [chosen, collateral, coverF]);

  const canAfford = !!order && !!wallet.balances && wallet.balances.usdc >= order.premium;

  const buy = useCallback(async () => {
    if (!wallet.client || !chosen || !order) return;
    setBusy(true);
    setNotice(null);
    try {
      const sig = await wallet.client.send.swap(
        new PublicKey(chosen.row.market_pda),
        "usdcToYes",
        order.amountIn,
        minOutput(order.quote, 100),
      );
      setNotice({ kind: "ok", text: `Covered: ${order.shares.toFixed(2)} YES for ${usd(order.premium)}.`, sig });
      await Promise.all([wallet.refresh(), refresh()]);
    } catch (e) {
      setNotice({ kind: "err", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }, [wallet, chosen, order, refresh]);

  const spotAge = spot ? Math.floor(Date.now() / 1000) - spot.ts : null;
  const liveRungs = rungs.filter((r) => r.row.end_ts > Date.now() / 1000);
  const verdict = chosen?.poolPrice != null && chosen.fairPrice != null ? priceVerdict(chosen.poolPrice, chosen.fairPrice) : null;

  return (
    <div className="page">
      <header className="top wrap">
        <div className="brand">
          <Logo size={30} /> Tripwire
          {CLUSTER.name === "devnet" && <span className="badge">devnet · test money</span>}
        </div>
        <WalletChip wallet={wallet} />
      </header>

      <section className="heroband">
        <div className="wrap hero">
          <p className="eyebrow">Liquidation cover for Solana perps</p>
          <h1>
            {liq && entry > 0 ? (
              <>
                Your SOL {side} liquidates at <em>{usd(liq)}</em>.
                {order && chosen ? <> Cover it for <em>{usd(order.premium)}</em>.</> : null}
              </>
            ) : (
              <>Set a tripwire at your liquidation price.</>
            )}
          </h1>
          <p className="sub">
            If Pyth's SOL price touches your barrier before expiry, each YES share pays $1. If it doesn't, you lose only the premium.
          </p>
        </div>
        <div className="tripwrap" aria-hidden>
          <TripLine />
          <span className="tripdot" />
          <span className="triplabel">touched → paid</span>
        </div>
      </section>

      <main className="wrap stack">
      <section className="grid">
        <div className="card">
          <h2>Your position</h2>
          <div className="field">
            <label>Asset · side</label>
            <div className="seg">
              <button className={side === "long" ? "on" : ""} onClick={() => { setSide("long"); setPicked(null); }}>
                SOL long
              </button>
              <button className={side === "short" ? "on" : ""} onClick={() => { setSide("short"); setPicked(null); }}>
                SOL short
              </button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="entry">
              Entry price {spot && entryText === null && <span className="muted">(live Pyth)</span>}
            </label>
            <div className="row">
              <input
                id="entry"
                inputMode="decimal"
                value={entryText ?? (spot ? spot.price.toFixed(2) : "")}
                onChange={(e) => setEntryText(e.target.value)}
              />
              {entryText !== null && (
                <button className="link" onClick={() => setEntryText(null)}>
                  use spot
                </button>
              )}
            </div>
          </div>
          <div className="field">
            <label htmlFor="lev">
              Leverage <strong>{leverage}×</strong>
            </label>
            <input id="lev" type="range" min={2} max={50} value={leverage} onChange={(e) => setLeverage(Number(e.target.value))} />
          </div>
          <div className="field">
            <label htmlFor="col">Collateral at risk (USD)</label>
            <input id="col" inputMode="decimal" value={collateral} onChange={(e) => setCollateral(Math.max(0, Number(e.target.value) || 0))} />
          </div>
          {liq && spot && (
            <dl className="facts">
              <div>
                <dt>Est. liquidation</dt>
                <dd>{usd(liq)}</dd>
              </div>
              <div>
                <dt>From spot</dt>
                <dd>{signedPct(distancePct(spot.price, liq))}</dd>
              </div>
              <div>
                <dt>Spot (Pyth)</dt>
                <dd>
                  {usd(spot.price)} <span className="muted">{spotAge !== null ? `${spotAge}s ago` : ""}</span>
                </dd>
              </div>
            </dl>
          )}
          <p className="fine">Estimate: isolated margin, 1% maintenance, fees and funding ignored. Venues differ slightly.</p>
        </div>

        <div className="card accent">
          <h2>Your cover</h2>
          {!loaded ? (
            <p className="muted">Loading markets…</p>
          ) : rec?.kind === "none" ? (
            <p className="muted">{rec.reason}</p>
          ) : rec?.kind === "too-close" && !manual ? (
            <p className="warn">
              Your liquidation ({usd(rec.liq)}) is closer than the nearest barrier ({usd(rec.nearest.row.barrier)}). You'd be
              liquidated before cover triggers. Lower your leverage, or pick a barrier from the ladder as partial protection.
            </p>
          ) : chosen && order ? (
            <>
              <div className="market">
                <div>
                  <div className="q">
                    Will SOL touch <strong>{usd(chosen.row.barrier)}</strong> before {new Date(chosen.row.end_ts * 1000).toUTCString().slice(5, 22)} UTC?
                  </div>
                  <div className="muted">
                    {spot && signedPct(distancePct(spot.price, chosen.row.barrier))} from spot · expires in {timeLeft(chosen.row.end_ts)}
                    {manual && " · picked manually"}
                  </div>
                </div>
              </div>

              <div className="field">
                <label>Payout if touched</label>
                <div className="seg">
                  {COVER_LEVELS.map((c) => (
                    <button key={c.f} className={coverF === c.f ? "on" : ""} onClick={() => setCoverF(c.f)}>
                      {c.label} · {usd(collateral * c.f, 0)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="outcomes">
                <div className="out bad">
                  <span>Touched & liquidated</span>
                  <strong>{usd(order.ifTouched)}</strong>
                  <small>without cover: {usd(-collateral)}</small>
                </div>
                <div className="out">
                  <span>Never touched</span>
                  <strong>{usd(order.ifNotTouched)}</strong>
                  <small>premium spent, position untouched</small>
                </div>
              </div>

              <dl className="facts">
                <div>
                  <dt>Premium</dt>
                  <dd>{usd(order.premium)}</dd>
                </div>
                <div>
                  <dt>YES shares</dt>
                  <dd>{order.shares.toFixed(2)}</dd>
                </div>
                <div>
                  <dt>Market odds</dt>
                  <dd>{chosen.poolPrice != null ? pct(chosen.poolPrice) : "—"}</dd>
                </div>
                <div>
                  <dt>Model odds</dt>
                  <dd>
                    {chosen.fairPrice != null ? pct(chosen.fairPrice) : "—"}{" "}
                    {verdict && <span className={`pill ${verdict}`}>{verdict}</span>}
                  </dd>
                </div>
              </dl>

              <button className="cta" disabled={busy || wallet.status !== "ready" || !canAfford} onClick={buy}>
                {busy
                  ? "Buying cover…"
                  : wallet.status !== "ready"
                    ? "Setting up wallet…"
                    : !canAfford
                      ? `Not enough ${CLUSTER.usdcSymbol}`
                      : `Buy cover · ${usd(order.premium)}`}
              </button>
              <p className="fine">
                Includes pm-AMM's 2% fee and up to 1% slippage. Pays out at expiry, after the touch is confirmed.
              </p>
            </>
          ) : (
            <p className="muted">Pick a barrier from the ladder below.</p>
          )}
          {notice && (
            <p className={notice.kind === "ok" ? "ok" : "warn"}>
              {notice.text}{" "}
              {notice.sig && (
                <a href={txUrl(notice.sig)} target="_blank" rel="noreferrer">
                  View transaction ↗
                </a>
              )}
            </p>
          )}
        </div>
      </section>

      <section className="ladders">
        {(["down", "up"] as const).map((dir) => (
          <LadderTable
            key={dir}
            dir={dir}
            rungs={liveRungs.filter((r) => r.row.direction === dir)}
            spot={spot?.price ?? null}
            liq={side === (dir === "down" ? "long" : "short") ? liq : null}
            chosen={chosen?.row.market_pda ?? null}
            active={wantDir === dir}
            loaded={loaded}
            onPick={(pda) => {
              setSide(dir === "down" ? "long" : "short");
              setPicked(pda);
            }}
          />
        ))}
      </section>
      {error && <p className="warn">{error}</p>}
      {picked && (
        <button className="link" onClick={() => setPicked(null)}>
          back to the recommended barrier
        </button>
      )}

      <MyCover wallet={wallet} rungs={rungs} onChange={refresh} />

      <section className="how">
        <div className="step">
          <span className="num">01</span>
          <h3>Enter your position</h3>
          <p>Entry, leverage and collateral. Tripwire estimates your liquidation price and what you'd lose.</p>
        </div>
        <div className="step">
          <span className="num">02</span>
          <h3>Buy cover in one tap</h3>
          <p>You buy YES on the nearest barrier above your liquidation price. Your cost is fixed up front, and both outcomes are shown before you sign.</p>
        </div>
        <div className="step">
          <span className="num">03</span>
          <h3>Settled by Pyth</h3>
          <p>Pyth's on-chain SOL price is read every minute. A touch closes the market to new cover, and it pays at expiry.</p>
        </div>
      </section>

      <section className="card honest">
        <h2>What to know</h2>
        <ul>
          <li><strong>Pays at expiry, not instantly.</strong> pm-AMM markets resolve after they end, so a morning touch pays at 16:00 UTC.</li>
          <li><strong>Doesn't stop liquidation.</strong> It pays you when liquidation-level prices happen.</li>
          <li><strong>Trusted resolver.</strong> On pm-AMM the market creator resolves; Tripwire's keeper does, and publishes the evidence for every decision.</li>
          <li><strong>One-minute samples.</strong> A wick that lives between two samples can be missed; an exchange cross-check holds the market instead of settling it.</li>
        </ul>
      </section>
      </main>

      <footer className="foot wrap">
        <span>
          Markets on{" "}
          <a href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">
            PREDICT's pm-AMM
          </a>{" "}
          · prices from Pyth · built on Solana
        </span>
        <a href="https://github.com/0xBaqi/tripwire" target="_blank" rel="noreferrer">
          GitHub ↗
        </a>
      </footer>
    </div>
  );
}

type Wallet = Trader;

function LadderTable(props: {
  dir: "down" | "up";
  rungs: Rung[];
  spot: number | null;
  liq: number | null;
  chosen: string | null;
  active: boolean;
  loaded: boolean;
  onPick: (pda: string) => void;
}) {
  const { dir, rungs, spot, liq, chosen, active, loaded, onPick } = props;
  const sorted = [...rungs].sort((a, b) => (dir === "down" ? b.row.barrier - a.row.barrier : a.row.barrier - b.row.barrier));
  return (
    <div className={`card ${active ? "" : "dim"}`}>
      <div className="cardhead">
        <h2>{dir === "down" ? "SOL crash odds" : "SOL pump odds"}</h2>
        <span className="muted">{dir === "down" ? "Covers longs" : "Covers shorts"}</span>
      </div>
      {loaded && !sorted.length && <p className="muted">No live markets yet. The next ladder opens after 16:00 UTC.</p>}
      {!!sorted.length && (
        <table className="ladder">
          <thead>
            <tr>
              <th>Barrier</th>
              <th>Move</th>
              <th>Odds</th>
              <th>Model</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const isChosen = chosen === r.row.market_pda;
              const covers = liq != null && (dir === "down" ? r.row.barrier >= liq : r.row.barrier <= liq);
              return (
                <tr
                  key={r.row.market_pda}
                  className={`${isChosen ? "chosen" : ""} ${r.buyable ? "" : "off"}`}
                  onClick={() => r.buyable && onPick(r.row.market_pda)}
                >
                  <td>{usd(r.row.barrier)}</td>
                  <td>{spot ? signedPct(distancePct(spot, r.row.barrier)) : "—"}</td>
                  <td>
                    <strong>{r.poolPrice != null ? pct(r.poolPrice) : "—"}</strong>
                  </td>
                  <td className="muted">{r.fairPrice != null ? pct(r.fairPrice) : "—"}</td>
                  <td>
                    {r.touched ? (
                      <span className="pill touched">touched</span>
                    ) : isChosen ? (
                      <span className="pill fair">selected</span>
                    ) : covers ? (
                      <span className="muted">covers you</span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {!!sorted.length && <p className="fine">Expires in {timeLeft(sorted[0]!.row.end_ts)}. Odds = pool price of YES; model = barrier-touch estimate.</p>}
    </div>
  );
}

function WalletChip({ wallet }: { wallet: Wallet }) {
  const [copied, setCopied] = useState(false);
  const { setVisible } = useWalletModal();
  const connect = (
    <button className="connect" onClick={() => setVisible(true)}>
      Connect wallet
    </button>
  );
  if (wallet.status === "error")
    return (
      <div className="wallet">
        <span className="chip warn">{wallet.error}</span>
        {wallet.kind === "burner" ? connect : null}
      </div>
    );
  if (!wallet.publicKey || wallet.status !== "ready")
    return (
      <div className="wallet">
        <span className="chip">{wallet.kind === "wallet" ? `Funding ${wallet.walletName}…` : "Creating your play wallet…"}</span>
      </div>
    );
  const pk = wallet.publicKey.toBase58();
  return (
    <div className="wallet">
      <span
        className="chip"
        title={wallet.kind === "burner" ? "A wallet made in this browser and funded by PREDICT's devnet faucet" : `Connected: ${wallet.walletName}`}
      >
        <span className="muted">{wallet.kind === "burner" ? "Play wallet" : wallet.walletName}</span>
        <a href={accountUrl(pk)} target="_blank" rel="noreferrer">
          {pk.slice(0, 4)}…{pk.slice(-4)}
        </a>
        <strong>
          {wallet.balances?.usdc.toFixed(2)} {CLUSTER.usdcSymbol}
        </strong>
        {wallet.kind === "burner" ? (
          <button
            className="link"
            onClick={() => {
              const k = wallet.exportKey();
              if (k) navigator.clipboard.writeText(k).then(() => setCopied(true));
            }}
          >
            {copied ? "key copied" : "export"}
          </button>
        ) : (
          <button className="link" onClick={() => wallet.disconnect()}>
            disconnect
          </button>
        )}
      </span>
      {wallet.kind === "burner" ? connect : null}
    </div>
  );
}

interface Holding {
  rung: Rung;
  yes: number;
}

function MyCover({ wallet, rungs, onChange }: { wallet: Wallet; rungs: Rung[]; onChange: () => void }) {
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const owner = wallet.publicKey;

  const load = useCallback(async () => {
    if (!owner || !wallet.client) return;
    const withAcct = rungs.filter((r) => r.account);
    if (!withAcct.length) return setHoldings([]);
    const atas = withAcct.map((r) => getAssociatedTokenAddressSync(r.account!.yesMint, owner));
    const infos = await wallet.connection.getMultipleParsedAccounts(atas);
    const out: Holding[] = [];
    infos.value.forEach((info, i) => {
      const data = info?.data as { parsed?: { info?: { tokenAmount?: { uiAmount?: number } } } } | undefined;
      const yes = data?.parsed?.info?.tokenAmount?.uiAmount ?? 0;
      if (yes > 0) out.push({ rung: withAcct[i]!, yes });
    });
    setHoldings(out);
  }, [owner, wallet.client, wallet.connection, rungs]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  if (!holdings.length) return null;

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

  return (
    <section className="card">
      <h2>Your positions</h2>
      <table className="ladder">
        <thead>
          <tr>
            <th>Market</th>
            <th>YES shares</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {holdings.map((h) => {
            const s = h.rung.state;
            const status = s?.winner === "yes" ? "paid out: claim" : s?.winner === "no" ? "expired, not touched" : h.rung.touched ? "touched: pays at expiry" : "active";
            return (
              <tr key={h.rung.row.market_pda}>
                <td>
                  SOL {h.rung.row.direction === "down" ? "≤" : "≥"} {usd(h.rung.row.barrier)} · {new Date(h.rung.row.end_ts * 1000).toUTCString().slice(5, 16)}
                </td>
                <td>{h.yes.toFixed(2)}</td>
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
    </section>
  );
}
