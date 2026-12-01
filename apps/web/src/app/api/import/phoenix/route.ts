// Read a wallet's open Phoenix perps positions (mainnet, read-only) and
// normalise them for the cover ticket. Proxied server-side so the browser
// doesn't depend on Phoenix's CORS policy. Nothing is signed or stored.
import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const API = "https://perp-api.phoenix.trade";

interface Ui {
  ui: string;
}
interface RawPosition {
  symbol: string;
  basePositionLots: string;
  entryPriceUsd?: string;
}
interface RawMargin {
  positionValue?: Ui;
  initialMargin?: Ui;
  maintenanceMargin?: Ui;
  liquidationPrice?: Ui;
}
interface RawSubaccount {
  subaccountIndex: number;
  positions?: RawPosition[];
  margin?: { positions?: Record<string, RawMargin>; riskTier?: string };
}

export interface ImportedPosition {
  venue: "Phoenix";
  symbol: string;
  side: "long" | "short";
  entry: number;
  notionalUsd: number;
  marginUsd: number;
  leverage: number;
  liquidation: number | null;
  subaccount: number;
}

const num = (s: string | undefined) => (s === undefined ? NaN : Number(s));

export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  try {
    new PublicKey(wallet);
  } catch {
    return NextResponse.json({ error: "Not a valid Solana address." }, { status: 400 });
  }

  const res = await fetch(`${API}/v1/trader/state/${encodeURIComponent(wallet)}`, { cache: "no-store" });
  if (res.status === 404) return NextResponse.json({ positions: [] });
  if (!res.ok) return NextResponse.json({ error: `Phoenix API ${res.status}` }, { status: 502 });
  const body = (await res.json()) as { snapshot?: { subaccounts?: RawSubaccount[] }; error?: string };
  if (body.error) return NextResponse.json({ positions: [] });

  const positions: ImportedPosition[] = [];
  for (const sa of body.snapshot?.subaccounts ?? []) {
    for (const p of sa.positions ?? []) {
      const lots = num(p.basePositionLots);
      if (!lots) continue;
      const m = sa.margin?.positions?.[p.symbol];
      const notional = Math.abs(num(m?.positionValue?.ui));
      const margin = num(m?.initialMargin?.ui);
      const liq = num(m?.liquidationPrice?.ui);
      positions.push({
        venue: "Phoenix",
        symbol: p.symbol,
        side: lots > 0 ? "long" : "short",
        entry: num(p.entryPriceUsd),
        notionalUsd: notional,
        marginUsd: margin,
        leverage: margin > 0 ? notional / margin : NaN,
        liquidation: liq > 0 ? liq : null,
        subaccount: sa.subaccountIndex,
      });
    }
  }
  return NextResponse.json({ positions });
}
