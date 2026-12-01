import type { Asset, Candle } from "@tripwire/core";

// Cross-check only: Coinbase Exchange public 1-minute candles (no key).
// Returns at most 300 candles per request, newest first:
// [time, low, high, open, close, volume].
const PRODUCT: Record<Asset, string> = { SOL: "SOL-USD", ETH: "ETH-USD", BTC: "BTC-USD" };

export async function candlesBetween(asset: Asset, from: number, to: number): Promise<Candle[]> {
  const out: Candle[] = [];
  for (let start = from - 60; start < to; start += 300 * 60) {
    const end = Math.min(start + 300 * 60, to);
    const url = `https://api.exchange.coinbase.com/products/${PRODUCT[asset]}/candles?granularity=60&start=${new Date(start * 1000).toISOString()}&end=${new Date(end * 1000).toISOString()}`;
    const res = await fetch(url, { headers: { "user-agent": "tripwire-keeper" } });
    if (!res.ok) throw new Error(`coinbase ${res.status}: ${await res.text()}`);
    const rows = (await res.json()) as [number, number, number, number, number, number][];
    for (const [ts, low, high] of rows) out.push({ ts, low, high });
    await new Promise((r) => setTimeout(r, 400)); // stay under public rate limits
  }
  return out.sort((a, b) => a.ts - b.ts);
}
