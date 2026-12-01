"use client";
// The wallet that trades: the user's own wallet when one is connected,
// otherwise the devnet burner (play money, no install).
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnchorProvider } from "@anchor-lang/core";
import { useAnchorWallet, useWallet } from "@solana/wallet-adapter-react";
import { PmAmmClient } from "@pm-amm/sdk";
import { CLUSTER } from "./cluster";
import { type Balances, ensureFunded, getBalances } from "./pm/burner";
import { useBurnerWallet } from "./pm/useBurnerWallet";

export type TraderStatus = "loading" | "funding" | "ready" | "error";

export function useTrader() {
  const burner = useBurnerWallet({ storageKey: "tripwire-burner", rpc: CLUSTER.rpc });
  const { connected, disconnect, wallet } = useWallet();
  const anchorWallet = useAnchorWallet();
  const connection = burner.connection;

  const [balances, setBalances] = useState<Balances | null>(null);
  const [status, setStatus] = useState<TraderStatus>("loading");
  const [error, setError] = useState<string | null>(null);

  const pkString = anchorWallet?.publicKey.toBase58() ?? null;
  const publicKey = useMemo(() => anchorWallet?.publicKey ?? null, [pkString]); // eslint-disable-line react-hooks/exhaustive-deps

  const client = useMemo(() => {
    if (!anchorWallet) return null;
    const provider = new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(provider, CLUSTER.programId, CLUSTER.usdcMint);
  }, [anchorWallet, connection]);

  // On connect: devnet wallets get test mUSDC + fee SOL; mainnet just reads balances.
  useEffect(() => {
    if (!publicKey) return;
    let cancelled = false;
    setStatus("funding");
    const run = CLUSTER.name === "devnet" ? ensureFunded(connection, publicKey) : getBalances(connection, publicKey).then((b) => ({ balances: b, fund: null }));
    run
      .then(({ balances, fund }) => {
        if (cancelled) return;
        setBalances(balances);
        const empty = balances.sol === 0 || balances.usdc === 0;
        if (fund && !fund.funded && empty) {
          setError(fund.reason);
          setStatus("error");
        } else {
          setError(null);
          setStatus("ready");
        }
      })
      .catch((e) => !cancelled && (setError(String(e)), setStatus("error")));
    return () => {
      cancelled = true;
    };
  }, [connection, publicKey]);

  const refresh = useCallback(async () => {
    if (publicKey) setBalances(await getBalances(connection, publicKey));
  }, [connection, publicKey]);

  if (connected && anchorWallet) {
    return {
      kind: "wallet" as const,
      walletName: wallet?.adapter.name ?? "Wallet",
      publicKey,
      client,
      connection,
      balances,
      status,
      error,
      refresh,
      exportKey: () => null as string | null,
      disconnect,
    };
  }
  return { kind: "burner" as const, walletName: "Play wallet", ...burner, disconnect: async () => {} };
}

export type Trader = ReturnType<typeof useTrader>;
