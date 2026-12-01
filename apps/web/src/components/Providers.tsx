"use client";
// Real wallets via wallet-standard: Phantom, Solflare, Backpack and others
// register themselves, so no per-wallet adapters are listed.
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import { CLUSTER } from "@/lib/cluster";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ConnectionProvider endpoint={CLUSTER.rpc}>
      <WalletProvider wallets={[]} autoConnect onError={(e) => console.warn("wallet:", e.message)}>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
