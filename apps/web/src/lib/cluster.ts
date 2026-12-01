// One switch for the network. pm-AMM has the same program ID on devnet and
// mainnet; only the RPC and the collateral mint change.
//
//   NEXT_PUBLIC_CLUSTER=devnet   (default) mock USDC, burner wallets
//   NEXT_PUBLIC_CLUSTER=mainnet  real USDC; burner wallets are refused
import { PublicKey } from "@solana/web3.js";

export type ClusterName = "devnet" | "mainnet";

interface Cluster {
  name: ClusterName;
  rpc: string;
  programId: PublicKey;
  usdcMint: PublicKey;
  usdcSymbol: string;
  /** Only devnet has a faucet, and only devnet allows a localStorage key. */
  faucetUrl: string | null;
  explorerSuffix: string;
}

const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");

const CLUSTERS: Record<ClusterName, Cluster> = {
  devnet: {
    name: "devnet",
    rpc: process.env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com",
    programId: PROGRAM_ID,
    usdcMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
    usdcSymbol: "mUSDC",
    faucetUrl: "https://pm-amm-devnet.vercel.app/api/faucet",
    explorerSuffix: "?cluster=devnet",
  },
  mainnet: {
    name: "mainnet",
    rpc: process.env.NEXT_PUBLIC_RPC_URL || "https://api.mainnet-beta.solana.com",
    programId: PROGRAM_ID,
    usdcMint: new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
    usdcSymbol: "USDC",
    faucetUrl: null,
    explorerSuffix: "",
  },
};

const name = (process.env.NEXT_PUBLIC_CLUSTER === "mainnet" ? "mainnet" : "devnet") as ClusterName;
export const CLUSTER: Cluster = CLUSTERS[name];

export const txUrl = (sig: string) => `https://solscan.io/tx/${sig}${CLUSTER.explorerSuffix}`;
export const accountUrl = (addr: string) => `https://solscan.io/account/${addr}${CLUSTER.explorerSuffix}`;
