// Fallback faucet for new play wallets. PREDICT's devnet faucet has a daily
// cap shared by every project using it; once it's hit, a new visitor can't get
// test money and can't try Tripwire. This sends a small amount of mUSDC (plus
// fee SOL) from the same sponsor wallet as /api/gas (never the keeper).
//
// Limits: one claim per wallet (only wallets that have never held mUSDC),
// a small fixed amount, and nothing once the sponsor runs low.
import { NextResponse } from "next/server";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import bs58 from "bs58";
import { CLUSTER } from "@/lib/cluster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CLAIM_USDC = 100;
const CLAIM_SOL = 0.015;
const USDC_DECIMALS = 6;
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
  if (!payer) return NextResponse.json({ error: "backup faucet not configured" }, { status: 503 });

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

  const mint = CLUSTER.usdcMint;
  const userAta = getAssociatedTokenAddressSync(mint, wallet);
  const sponsorAta = getAssociatedTokenAddressSync(mint, payer.publicKey);
  const [userAtaInfo, sponsorUsdc, sponsorLamports, userLamports] = await Promise.all([
    conn.getAccountInfo(userAta),
    conn.getTokenAccountBalance(sponsorAta).then((b) => Number(b.value.uiAmount ?? 0)).catch(() => 0),
    conn.getBalance(payer.publicKey),
    conn.getBalance(wallet),
  ]);

  // One claim per wallet: a wallet that has ever held mUSDC has its token account already.
  if (userAtaInfo) return NextResponse.json({ error: "this wallet already got test money" }, { status: 403 });
  if (sponsorUsdc < CLAIM_USDC || sponsorLamports < (SPONSOR_FLOOR_SOL + CLAIM_SOL) * LAMPORTS_PER_SOL) {
    return NextResponse.json({ error: "backup faucet is empty, try again later" }, { status: 503 });
  }

  const tx = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, userAta, wallet, mint),
    createTransferCheckedInstruction(sponsorAta, mint, userAta, payer.publicKey, CLAIM_USDC * 10 ** USDC_DECIMALS, USDC_DECIMALS),
  );
  const sol = userLamports < CLAIM_SOL * LAMPORTS_PER_SOL ? CLAIM_SOL : 0;
  if (sol) tx.add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: wallet, lamports: Math.round(sol * LAMPORTS_PER_SOL) }));
  const signature = await sendAndConfirmTransaction(conn, tx, [payer], { commitment: "confirmed" });
  return NextResponse.json({ signature, amount: CLAIM_USDC, sol });
}
