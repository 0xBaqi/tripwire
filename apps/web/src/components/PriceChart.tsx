"use client";
// Kalshi-style live chart: the Pyth price since the ladder opened, every
// barrier as a dashed line with its odds, and the user's liquidation price.
import { useMemo } from "react";
import type { Rung } from "@/lib/useTripwire";

const W = 1000;
const H = 340;
const PAD_R = 0.82; // plot uses the left 82%; labels sit on the right

export function PriceChart(props: {
  history: { ts: number; price: number }[];
  spot: number | null;
  rungs: Rung[];
  liq: number | null;
  chosen: string | null;
  onPick: (r: Rung) => void;
}) {
  const { history, spot, rungs, liq, chosen, onPick } = props;

  const view = useMemo(() => {
    if (history.length < 2 || !spot) return null;
    const prices = history.map((p) => p.price);
    let lo = Math.min(...prices, spot);
    let hi = Math.max(...prices, spot);
    // Show the nearest barriers on each side, and the liquidation price if close.
    const near = (p: number) => Math.abs(p / spot - 1) <= 0.115;
    for (const r of rungs) if (near(r.row.barrier)) (lo = Math.min(lo, r.row.barrier)), (hi = Math.max(hi, r.row.barrier));
    if (liq && near(liq)) (lo = Math.min(lo, liq)), (hi = Math.max(hi, liq));
    const pad = (hi - lo) * 0.08 || spot * 0.01;
    lo -= pad;
    hi += pad;
    const t0 = history[0]!.ts;
    const t1 = history[history.length - 1]!.ts;
    const x = (t: number) => ((t - t0) / Math.max(t1 - t0, 1)) * W * PAD_R;
    const y = (p: number) => H - ((p - lo) / (hi - lo)) * H;
    const step = Math.max(1, Math.floor(history.length / 400));
    const pts = history.filter((_, i) => i % step === 0 || i === history.length - 1).map((p) => `${x(p.ts).toFixed(1)},${y(p.price).toFixed(1)}`);
    return { lo, hi, y, line: pts.join(" "), last: { x: x(t1), y: y(history[history.length - 1]!.price) }, t0, t1 };
  }, [history, spot, rungs, liq]);

  if (!view) return <div className="chart empty muted">Loading the Pyth price…</div>;
  const inRange = (p: number) => p >= view.lo && p <= view.hi;
  const pctY = (p: number) => `${(view.y(p) / H) * 100}%`;
  const off = rungs.filter((r) => !inRange(r.row.barrier));
  const hours = Math.max(1, Math.round((view.t1 - view.t0) / 3600));

  return (
    <div className="chart">
      <div className="plot">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="SOL price with cover barriers">
        <defs>
          <linearGradient id="fade" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#f2f3f5" stopOpacity="0.10" />
            <stop offset="1" stopColor="#f2f3f5" stopOpacity="0" />
          </linearGradient>
        </defs>
        {rungs.filter((r) => inRange(r.row.barrier)).map((r) => (
          <line
            key={r.row.market_pda}
            x1="0"
            x2={W}
            y1={view.y(r.row.barrier)}
            y2={view.y(r.row.barrier)}
            stroke={r.touched ? "#ff6b5e" : "#ff7f1f"}
            strokeOpacity={chosen === r.row.market_pda ? 1 : 0.45}
            strokeWidth={chosen === r.row.market_pda ? 2.4 : 1.4}
            strokeDasharray="8 7"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {liq && inRange(liq) && (
          <line x1="0" x2={W} y1={view.y(liq)} y2={view.y(liq)} stroke="#ff6b5e" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        )}
        <polygon points={`0,${H} ${view.line} ${view.last.x},${H}`} fill="url(#fade)" />
        <polyline points={view.line} fill="none" stroke="#f2f3f5" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <span className="nowdot" style={{ left: `${(view.last.x / W) * 100}%`, top: `${(view.last.y / H) * 100}%` }} />
      {rungs.filter((r) => inRange(r.row.barrier)).map((r) => (
        <button
          key={r.row.market_pda}
          className={`lvl ${chosen === r.row.market_pda ? "on" : ""} ${r.touched ? "hit" : ""}`}
          style={{ top: pctY(r.row.barrier) }}
          onClick={() => r.buyable && onPick(r)}
          disabled={!r.buyable}
          title={r.touched ? "Touched: pays at expiry" : "Cover against this barrier"}
        >
          ${r.row.barrier.toFixed(2)} <b>{r.touched ? "hit" : r.poolPrice != null ? `${Math.round(r.poolPrice * 100)}%` : "—"}</b>
        </button>
      ))}
      {liq && inRange(liq) && (
        <span className="lvl liq" style={{ top: pctY(liq) }}>
          liq ${liq.toFixed(2)}
        </span>
      )}
      </div>
      <div className="chartfoot">
        <span>Pyth SOL/USD · last {hours}h · 1-minute samples</span>
        {off.length > 0 && <span>{off.length} further barriers off-chart</span>}
      </div>
    </div>
  );
}
