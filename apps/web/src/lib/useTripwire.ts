"use client";
// Live data for the cover screen: spot price (Pyth via the sampler), the
// ladder from Supabase, and each market's on-chain pool state.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { PmAmmClient, type MarketAccount } from "@pm-amm/sdk";
import { touchProbability, type Asset } from "@tripwire/core";
import { CLUSTER } from "./cluster";
import { latestPrice, lowSince, recentMarkets, type MarketRow, type Sample } from "./data";
import { fetchMarkets, marketState, type MarketState } from "./pm/pm-amm-helpers";

export interface Rung {
  row: MarketRow;
  account: MarketAccount | null;
  state: MarketState | null;
  /** Pool YES price = the market's odds of a touch. */
  poolPrice: number | null;
  /** Barrier-touch model price at the current spot. */
  fairPrice: number | null;
  /** Touched per the keeper, or per the newest samples (no waiting for the keeper). */
  touched: boolean;
  /** Cover can still be bought. */
  buyable: boolean;
}

const POLL_MS = 15_000; // public devnet RPC rate-limits hard

export function useTripwire(asset: Asset = "SOL") {
  const connection = useMemo(() => new Connection(CLUSTER.rpc, "confirmed"), []);
  const reader = useMemo(
    () => PmAmmClient.readOnly(connection, CLUSTER.programId, CLUSTER.usdcMint),
    [connection],
  );
  const [spot, setSpot] = useState<Sample | null>(null);
  const [rungs, setRungs] = useState<Rung[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const now = Math.floor(Date.now() / 1000);
      const [price, rows] = await Promise.all([latestPrice(asset), recentMarkets(now, 10)]);
      const mine = rows.filter((r) => r.asset === asset);
      const accounts = mine.length ? await fetchMarkets(reader, mine.map((r) => new PublicKey(r.market_pda))) : [];
      const live = mine.filter((r) => r.end_ts > now);
      const low = live.length ? await lowSince(asset, Math.min(...live.map((r) => r.open_ts))) : null;

      setSpot(price);
      setRungs(
        mine.map((row, i) => {
          const account = accounts[i] ?? null;
          const state = account ? marketState(account, now) : null;
          const sampleTouch =
            !!low && low.ts >= row.open_ts && (row.direction === "down" ? low.price <= row.barrier : low.price >= row.barrier);
          const touched = row.status !== "open" || sampleTouch || (!!price && (row.direction === "down" ? price.price <= row.barrier : price.price >= row.barrier));
          const fairPrice =
            price && row.end_ts > now
              ? touchProbability({ spot: price.price, barrier: row.barrier, sigma: row.sigma, remainingSecs: row.end_ts - now })
              : null;
          return {
            row,
            account,
            state,
            poolPrice: state ? state.price : null,
            fairPrice,
            touched,
            buyable: !!state && !state.expired && !state.resolved && !touched,
          };
        }),
      );
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, [asset, reader]);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  return { spot, rungs, error, loaded, refresh: load, connection };
}
