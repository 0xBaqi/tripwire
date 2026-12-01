import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";

// The pm-AMM program has the same ID on mainnet with real USDC. The keeper
// refuses to run unless the RPC's genesis hash is devnet's.
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

export function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

export async function devnetClient() {
  const conn = new Connection(need("DEVNET_RPC_URL"), "confirmed");
  const genesis = await conn.getGenesisHash();
  if (genesis !== DEVNET_GENESIS) throw new Error(`refusing to sign: RPC genesis ${genesis} is not devnet`);
  const keypair = Keypair.fromSecretKey(bs58.decode(need("KEEPER_SECRET_KEY")));
  const provider = new AnchorProvider(conn, new Wallet(keypair), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, new PublicKey(need("PMAMM_PROGRAM_ID")), new PublicKey(need("PMAMM_COLLATERAL_MINT")));
  return { conn, keypair, client };
}
