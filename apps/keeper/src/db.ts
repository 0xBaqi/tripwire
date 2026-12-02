import type { Asset, PriceSample } from "@tripwire/core";
import { need } from "./env";

// Minimal PostgREST client over fetch (service role). Keeps the keeper free of
// the Supabase SDK.
async function rest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = need("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(`${need("SUPABASE_URL")}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", ...init.headers },
  });
  if (!res.ok) throw new Error(`supabase ${res.status} ${path}: ${await res.text()}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export interface MarketRow {
  market_pda: string;
  name: string;
  asset: Asset;
  barrier: number;
  direction: "down" | "up";
  open_ts: number;
  end_ts: number;
  reference_price: number;
  sigma: number;
  initial_price_bps: number;
  create_sig: string;
  status: "open" | "touched" | "held" | "resolved_yes" | "resolved_no";
  touch_price?: number | null;
  touch_ts?: number | null;
  evidence?: unknown;
  resolve_sig?: string | null;
  resolved_at?: string | null;
  listed?: boolean;
}

/** All samples for an asset in [from, to], paginated past PostgREST's row cap. */
export async function samplesBetween(asset: Asset, from: number, to: number): Promise<PriceSample[]> {
  const out: PriceSample[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await rest<PriceSample[]>(
      `price_samples?select=ts,price,conf&asset=eq.${asset}&ts=gte.${from}&ts=lte.${to}&order=ts.asc&limit=1000&offset=${offset}`,
    );
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

export async function latestSample(asset: Asset): Promise<PriceSample | undefined> {
  const rows = await rest<PriceSample[]>(`price_samples?select=ts,price,conf&asset=eq.${asset}&order=ts.desc&limit=1`);
  return rows[0];
}

export const insertMarket = (row: MarketRow) => rest<void>("markets", { method: "POST", body: JSON.stringify(row), headers: { prefer: "return=minimal" } });

export const updateMarket = (pda: string, patch: Partial<MarketRow>) =>
  rest<void>(`markets?market_pda=eq.${pda}`, { method: "PATCH", body: JSON.stringify(patch), headers: { prefer: "return=minimal" } });

export const marketsWhere = (query: string) => rest<MarketRow[]>(`markets?select=*&${query}`);

export interface TradeRow {
  signature: string;
  market_pda: string;
  kind: "buy" | "sell" | "claim";
  side: "yes" | "no" | null;
  trader: string;
  usdc: number;
  shares: number;
  fee: number;
  ts: number;
  slot: number;
  internal: boolean;
}

export const insertTrades = (rows: TradeRow[]) =>
  rest<void>("trades", { method: "POST", body: JSON.stringify(rows), headers: { prefer: "resolution=ignore-duplicates,return=minimal" } });

export const tradeSignatures = (pda: string) =>
  rest<{ signature: string }[]>(`trades?select=signature&market_pda=eq.${pda}&limit=10000`).then((r) => new Set(r.map((x) => x.signature)));

export interface BarrierRequestRow {
  id: number;
  created_at: string;
  direction: "down" | "up";
  barrier: number;
}

export const pendingRequests = (asset: string) =>
  rest<BarrierRequestRow[]>(`barrier_requests?select=id,created_at,direction,barrier&asset=eq.${asset}&status=eq.pending&order=created_at.asc&limit=500`);

export const updateRequests = (ids: number[], patch: { status: "listed" | "merged" | "skipped"; market_pda?: string; note?: string }) =>
  rest<void>(`barrier_requests?id=in.(${ids.join(",")})`, { method: "PATCH", body: JSON.stringify(patch), headers: { prefer: "return=minimal" } });
