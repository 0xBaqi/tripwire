"use client";
import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CLUSTER, accountUrl } from "@/lib/cluster";
import type { Trader } from "@/lib/useTrader";

type Wallet = Trader;

export function WalletChip({ wallet }: { wallet: Wallet }) {
  const [copied, setCopied] = useState(false);
  const { setVisible } = useWalletModal();
  const { select, wallet: selected, connected } = useWallet();
  // After a cancelled or wrong-account connect, the adapter keeps the wallet
  // selected and picking it again is a no-op. Clear it so the next pick connects.
  const openPicker = () => {
    if (selected && !connected) select(null);
    setVisible(true);
  };
  const connect = (
    <button className="connect" onClick={openPicker}>
      Connect wallet
    </button>
  );
  if (wallet.status === "error")
    return (
      <div className="wallet">
        <span className="chip warn">{wallet.error}</span>
        {wallet.kind === "burner" ? connect : null}
      </div>
    );
  if (!wallet.publicKey || wallet.status !== "ready")
    return (
      <div className="wallet">
        <span className="chip">{wallet.kind === "wallet" ? `Funding ${wallet.walletName}…` : "Creating your play wallet…"}</span>
      </div>
    );
  const pk = wallet.publicKey.toBase58();
  return (
    <div className="wallet">
      <span
        className="chip"
        title={wallet.kind === "burner" ? "A wallet made in this browser and funded by PREDICT's devnet faucet" : `Connected: ${wallet.walletName}`}
      >
        <span className="muted">{wallet.kind === "burner" ? "Play wallet" : wallet.walletName}</span>
        <a href={accountUrl(pk)} target="_blank" rel="noreferrer">
          {pk.slice(0, 4)}…{pk.slice(-4)}
        </a>
        <strong>
          {wallet.balances?.usdc.toFixed(2)} {CLUSTER.usdcSymbol}
        </strong>
        {wallet.kind === "burner" ? (
          <button
            className="link"
            onClick={() => {
              const k = wallet.exportKey();
              if (k) navigator.clipboard.writeText(k).then(() => setCopied(true));
            }}
          >
            {copied ? "key copied" : "export"}
          </button>
        ) : (
          <button className="link" onClick={() => wallet.disconnect()}>
            disconnect
          </button>
        )}
      </span>
      {wallet.kind === "burner" ? connect : null}
    </div>
  );
}

