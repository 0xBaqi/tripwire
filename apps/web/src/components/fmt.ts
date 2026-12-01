export const usd = (n: number, dp = 2) =>
  `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
export const when = (ts: number) => new Date(ts * 1000).toUTCString().slice(5, 22) + " UTC";
export function ago(ts: number) {
  const s = Math.floor(Date.now() / 1000) - ts;
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
export const marketLabel = (m: { asset: string; direction: "down" | "up"; barrier: number; end_ts: number }) =>
  `${m.asset} ${m.direction === "down" ? "≤" : "≥"} ${usd(m.barrier)} · ${new Date(m.end_ts * 1000).toUTCString().slice(5, 11)}`;
