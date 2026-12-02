"use client";
// "Import from Phoenix": read a wallet's live Phoenix perps positions and load
// one into the cover ticket, with Phoenix's own liquidation price.
import { useState } from "react";
import type { ImportedPosition } from "@/app/api/import/phoenix/route";

const COVERED = new Set(["SOL"]);
const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 })}`;

export function ImportPanel({ defaultWallet, onPick }: { defaultWallet: string | null; onPick: (p: ImportedPosition) => void }) {
  const [open, setOpen] = useState(false);
  const [wallet, setWallet] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [positions, setPositions] = useState<ImportedPosition[] | null>(null);

  const load = async (addr: string) => {
    setLoading(true);
    setError(null);
    setPositions(null);
    try {
      const res = await fetch(`/api/import/phoenix?wallet=${encodeURIComponent(addr.trim())}`);
      const body = (await res.json()) as { positions?: ImportedPosition[]; error?: string };
      if (!res.ok || body.error) throw new Error(body.error ?? `error ${res.status}`);
      setPositions(body.positions ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  if (!open)
    return (
      <button
        className="importbtn"
        onClick={() => {
          setOpen(true);
          const w = defaultWallet ?? "";
          setWallet(w);
          if (w) load(w);
        }}
      >
        <span className="dotp" /> Import my position from Phoenix
      </button>
    );

  return (
    <div className="importbox">
      <div className="cardhead">
        <strong>Phoenix positions</strong>
        <button className="link" onClick={() => setOpen(false)}>
          close
        </button>
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (wallet.trim()) load(wallet);
        }}
      >
        <input aria-label="Phoenix wallet address" placeholder="Solana wallet address" value={wallet} onChange={(e) => setWallet(e.target.value)} spellCheck={false} />
        <button className="small" disabled={loading || !wallet.trim()}>
          {loading ? "…" : "Load"}
        </button>
      </form>
      <p className="fine">Read-only from Phoenix's public API (mainnet). Nothing is signed or stored.</p>
      {error && <p className="warn">{error}</p>}
      {positions && !positions.length && <p className="muted">No open Phoenix positions for this wallet.</p>}
      {positions?.map((p) => {
        const ok = COVERED.has(p.symbol) && p.liquidation != null;
        return (
          <button key={`${p.subaccount}-${p.symbol}`} className="improw" disabled={!ok} onClick={() => ok && onPick(p)}>
            <span>
              <strong>
                {p.symbol} {p.side}
              </strong>{" "}
              <span className="muted">· {usd(p.notionalUsd)} at {usd(p.entry)}</span>
            </span>
            <span className={ok ? "red" : "muted"}>{ok ? `liq ${usd(p.liquidation!)} →` : `no ${p.symbol} cover yet`}</span>
          </button>
        );
      })}
    </div>
  );
}
