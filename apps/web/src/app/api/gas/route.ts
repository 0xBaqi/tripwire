// Devnet gas drip for burner wallets. PREDICT's faucet gives mUSDC but its SOL
// reserve can run dry, and a wallet with no SOL can't pay fees. This sends a
// small amount of devnet SOL from a dedicated sponsor wallet (never the keeper).
//
// Limits: only wallets that already hold mUSDC (went through the faucet), only
// when they're nearly empty, and never below the sponsor's floor.
import { NextResponse } from "next/server";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import bs58 from "bs58";
import { CLUSTER } from "@/lib/cluster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DRIP_SOL = 0.015; // ~4 first trades (token account rent + fees)
const LOW_SOL = 0.004;
const SPONSOR_FLOOR_SOL = 0.2;
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

function sponsor(): Keypair | null {
  const raw = process.env.SPONSOR_SECRET_KEY?.trim();
  if (!raw) return null;
  return Keypair.fromSecretKey(raw.startsWith("[") ? Uint8Array.from(JSON.parse(raw)) : bs58.decode(raw));
}

export async function POST(req: Request) {
  if (CLUSTER.name !== "devnet") return NextResponse.json({ error: "devnet only" }, { status: 503 });
  const payer = sponsor();
  if (!payer) return NextResponse.json({ error: "gas drip not configured" }, { status: 503 });

  let wallet: PublicKey;
  try {
    const body = (await req.json()) as { wallet?: string };
    wallet = new PublicKey(String(body.wallet));
  } catch {
    return NextResponse.json({ error: "bad wallet" }, { status: 400 });
  }

  const conn = new Connection(process.env.DEVNET_RPC_URL || CLUSTER.rpc, "confirmed");
  if ((await conn.getGenesisHash()) !== DEVNET_GENESIS) {
    return NextResponse.json({ error: "rpc is not devnet" }, { status: 503 });
  }

  const ata = getAssociatedTokenAddressSync(CLUSTER.usdcMint, wallet);
  const [lamports, sponsorLamports, usdc] = await Promise.all([
    conn.getBalance(wallet),
    conn.getBalance(payer.publicKey),
    conn.getTokenAccountBalance(ata).then((b) => Number(b.value.uiAmount ?? 0)).catch(() => 0),
  ]);

  if (usdc <= 0) return NextResponse.json({ error: "claim mUSDC from the faucet first" }, { status: 403 });
  if (lamports >= LOW_SOL * LAMPORTS_PER_SOL) return NextResponse.json({ ok: true, sol: 0, skipped: "enough SOL" });
  if (sponsorLamports < (SPONSOR_FLOOR_SOL + DRIP_SOL) * LAMPORTS_PER_SOL) {
    return NextResponse.json({ error: "gas sponsor is empty, try again later" }, { status: 503 });
  }

  const tx = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: wallet, lamports: Math.round(DRIP_SOL * LAMPORTS_PER_SOL) }),
  );
  const signature = await sendAndConfirmTransaction(conn, tx, [payer], { commitment: "confirmed" });
  return NextResponse.json({ ok: true, sol: DRIP_SOL, signature });
}
