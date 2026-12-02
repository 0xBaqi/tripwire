// Live share card: what liquidation cover costs on today's SOL ladder. Every shared Tripwire
// link previews the current ladder.
import { ImageResponse } from "next/og";
import { oddsSnapshot } from "@/lib/server/odds";

export const runtime = "nodejs";
export const revalidate = 300;
export const alt = "Tripwire: liquidation cover for SOL perps, with today's live cover prices";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const ORANGE = "#ff7f1f";
const BG = "#0b0d10";
const TEXT = "#f2f3f5";
const MUTED = "#8a919c";
const LINE = "#232831";

function Mark() {
  return (
    <svg width="56" height="56" viewBox="100 100 600 600">
      <path d="M400 165V480" stroke={TEXT} strokeWidth="26" strokeLinecap="round" />
      <rect x="326" y="216" width="148" height="208" rx="24" fill={TEXT} />
      <circle cx="400" cy="544" r="64" fill={ORANGE} opacity=".28" />
      <path d="M150 544H650" stroke={ORANGE} strokeWidth="30" strokeLinecap="round" />
      <circle cx="400" cy="544" r="34" fill={ORANGE} />
    </svg>
  );
}

export default async function Image() {
  let snap: Awaited<ReturnType<typeof oddsSnapshot>> | null = null;
  try {
    snap = await oddsSnapshot();
  } catch {
    snap = null;
  }
  const rows = snap?.rows ?? [];
  const day = snap?.endTs ? new Date(snap.endTs * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null;
  const settle = day ? `${day}, 16:00 UTC` : "next ladder at 16:00 UTC";
  const up = rows.filter((r) => r.direction === "up");
  const down = rows.filter((r) => r.direction === "down");

  const Row = ({ r }: { r: (typeof rows)[number] }) => (
    <div style={{ display: "flex", alignItems: "center", gap: 18, height: 56 }}>
      <div style={{ display: "flex", flexDirection: "column", width: 150 }}>
        <span style={{ fontSize: 28, fontWeight: 700, color: TEXT }}>${r.barrier.toFixed(2)}</span>
        <span style={{ fontSize: 18, color: MUTED }}>{`${r.movePct > 0 ? "+" : "−"}${Math.abs(r.movePct).toFixed(1)}%`}</span>
      </div>
      <div style={{ display: "flex", position: "relative", width: 300, height: 34, background: "#13161b", border: `1px solid ${LINE}`, borderRadius: 8 }}>
        <div style={{ display: "flex", width: `${Math.max(2, Math.min(100, (r.odds ?? 0) * 100))}%`, height: "100%", background: r.touched ? "#ff6b5e" : ORANGE, opacity: 0.75, borderRadius: 7 }} />
      </div>
      <span style={{ fontSize: 30, fontWeight: 700, color: r.touched ? "#ff6b5e" : TEXT, width: 110 }}>
        {r.touched ? "hit" : r.odds != null ? `${Math.max(1, Math.round(r.odds * 100))}¢` : "—"}
      </span>
    </div>
  );

  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: BG, padding: "48px 64px", color: TEXT, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 420 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <Mark />
              <span style={{ fontSize: 44, fontWeight: 800 }}>Tripwire</span>
            </div>
            <span style={{ fontSize: 46, fontWeight: 800, lineHeight: 1.1 }}>Liquidation cover for SOL perps</span>
            <span style={{ fontSize: 24, color: MUTED, lineHeight: 1.35 }}>
              {`Pays $1 per share at expiry if Pyth's SOL price touches the barrier. Doesn't stop liquidation. Settles ${settle}.`}
            </span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 22, color: MUTED }}>SOL now (Pyth)</span>
            <span style={{ fontSize: 56, fontWeight: 800 }}>{snap?.spot ? `$${snap.spot.toFixed(2)}` : "—"}</span>
            <span style={{ fontSize: 22, color: ORANGE, letterSpacing: 2 }}>TRIPWIRE.BARONAL.XYZ</span>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", marginLeft: 48, gap: 4, flex: 1 }}>
          {rows.length === 0 && <span style={{ fontSize: 30, color: MUTED }}>Next ladder opens after 16:00 UTC</span>}
          {up.length > 0 && <span style={{ fontSize: 18, color: MUTED, letterSpacing: 2 }}>SHORT COVER · COST PER $1 PAYOUT</span>}
          {up.map((r) => (
            <Row key={`u${r.barrier}`} r={r} />
          ))}
          {down.length > 0 && <span style={{ fontSize: 18, color: MUTED, letterSpacing: 2, marginTop: 10 }}>LONG COVER · COST PER $1 PAYOUT</span>}
          {down.map((r) => (
            <Row key={`d${r.barrier}`} r={r} />
          ))}
        </div>
      </div>
    ),
    size,
  );
}
