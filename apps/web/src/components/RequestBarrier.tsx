"use client";

// Users can't create markets themselves (each one needs seed liquidity and a
// resolver), so they ask for a barrier and the keeper lists the most-requested
// ones in the next daily ladder. Every request and what happened to it is public.
import { useCallback, useEffect, useState } from "react";
import { recentRequests, requestBarrier, type BarrierRequest } from "@/lib/data";

const MAX_DISTANCE = 0.3;
const DAILY_LIMIT = 3;
const usd = (n: number) => `$${n.toFixed(2)}`;

function usedToday(): number {
  try {
    const raw = JSON.parse(localStorage.getItem("tw-requests") ?? "[]") as number[];
    return raw.filter((t) => Date.now() - t < 86400_000).length;
  } catch {
    return 0;
  }
}
function noteUse() {
  try {
    const raw = JSON.parse(localStorage.getItem("tw-requests") ?? "[]") as number[];
    localStorage.setItem("tw-requests", JSON.stringify([...raw.filter((t) => Date.now() - t < 86400_000), Date.now()]));
  } catch {
    /* storage unavailable: the server-side caps still apply */
  }
}

export function RequestBarrier({ spot, wallet }: { spot: number | null; wallet: string | null }) {
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [requests, setRequests] = useState<BarrierRequest[]>([]);

  const load = useCallback(() => {
    recentRequests().then(setRequests).catch(() => {});
  }, []);
  useEffect(load, [load]);

  const price = Number(text);
  const dist = spot && price > 0 ? price / spot - 1 : null;
  const problem =
    !text.trim() ? null
    : !(price > 0) ? "Enter a price in dollars, like 67.50."
    : dist == null ? "Waiting for the live price."
    : Math.abs(dist) < 0.01 ? "That's within 1% of the current price. Pick a level further away."
    : Math.abs(dist) > MAX_DISTANCE ? "Keep it within 30% of the current price."
    : null;

  const submit = async () => {
    if (!spot || problem || !(price > 0)) return;
    if (usedToday() >= DAILY_LIMIT) {
      setMsg({ ok: false, text: `You've sent ${DAILY_LIMIT} requests today. Try again tomorrow.` });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      await requestBarrier({ direction: price < spot ? "down" : "up", barrier: Math.round(price * 100) / 100, spot, wallet });
      noteUse();
      setText("");
      setMsg({ ok: true, text: `Requested ${usd(price)}. The most-requested barriers are added to the next ladder at 16:10 UTC.` });
      load();
    } catch {
      setMsg({ ok: false, text: "Couldn't send that request. Try again in a moment." });
    } finally {
      setBusy(false);
    }
  };

  // Pending requests grouped to the cent, most-requested first.
  const pending = new Map<number, number>();
  for (const r of requests) if (r.status === "pending") pending.set(r.barrier, (pending.get(r.barrier) ?? 0) + 1);
  const top = [...pending.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const handled = requests.filter((r) => r.status !== "pending").slice(0, 4);

  return (
    <div className="request">
      <label htmlFor="req" className="flabel">
        Want a different barrier?
      </label>
      <div className="reqrow">
        <input
          id="req"
          inputMode="decimal"
          placeholder={spot ? `e.g. ${(spot * 0.93).toFixed(2)}` : "price in USD"}
          value={text}
          aria-invalid={!!problem}
          aria-describedby="req-help"
          onChange={(e) => (setText(e.target.value), setMsg(null))}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <button className="small" disabled={busy || !!problem || !text.trim() || !spot} onClick={submit}>
          {busy ? "Sending…" : "Request"}
        </button>
      </div>
      <p id="req-help" className={problem || (msg && !msg.ok) ? "warn sm" : "muted sm"} role={msg ? "status" : undefined}>
        {problem ??
          msg?.text ??
          (dist != null
            ? `${price < (spot ?? 0) ? "Covers longs" : "Covers shorts"}: pays if SOL ${price < (spot ?? 0) ? "falls" : "rises"} ${Math.abs(dist * 100).toFixed(1)}%.`
            : "Name a price and the next daily ladder can list it. Requests are public.")}
      </p>
      {top.length > 0 && (
        <p className="muted sm">
          Requested for the next ladder: {top.map(([b, n]) => `${usd(b)}${n > 1 ? ` ×${n}` : ""}`).join(" · ")}
        </p>
      )}
      {handled.length > 0 && (
        <p className="muted sm">
          Recently handled:{" "}
          {handled.map((r) => `${usd(r.barrier)} ${r.status === "listed" ? "listed" : r.status === "merged" ? "matched an existing rung" : "skipped"}`).join(" · ")}
        </p>
      )}
    </div>
  );
}
