// Top up the web app's devnet sponsor (app/api/gas and app/api/fund) from the keeper.
// The sponsor is a separate wallet so the web app can never spend keeper funds
// beyond what is sent here.
//
//   SPONSOR_PUBKEY=... FUND_SOL=3 FUND_USDC=1000 pnpm fund-sponsor
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { devnetClient, need } from "./env";

const MAX_SOL = 5;
const MAX_USDC = 3000;
const USDC_DECIMALS = 6;

async function main() {
  const to = new PublicKey(need("SPONSOR_PUBKEY"));
  const sol = Number(process.env.FUND_SOL || "0");
  const usdc = Number(process.env.FUND_USDC || "0");
  if (!(sol >= 0 && sol <= MAX_SOL)) throw new Error(`FUND_SOL must be in [0, ${MAX_SOL}]`);
  if (!(usdc >= 0 && usdc <= MAX_USDC)) throw new Error(`FUND_USDC must be in [0, ${MAX_USDC}]`);
  if (sol === 0 && usdc === 0) throw new Error("nothing to send: set FUND_SOL and/or FUND_USDC");
  const { conn, keypair } = await devnetClient(); // refuses anything but devnet

  const tx = new Transaction();
  if (sol > 0) {
    tx.add(SystemProgram.transfer({ fromPubkey: keypair.publicKey, toPubkey: to, lamports: Math.round(sol * LAMPORTS_PER_SOL) }));
  }
  if (usdc > 0) {
    const mint = new PublicKey(need("PMAMM_COLLATERAL_MINT"));
    const fromAta = getAssociatedTokenAddressSync(mint, keypair.publicKey);
    const toAta = getAssociatedTokenAddressSync(mint, to);
    tx.add(
      createAssociatedTokenAccountIdempotentInstruction(keypair.publicKey, toAta, to, mint),
      createTransferCheckedInstruction(fromAta, mint, toAta, keypair.publicKey, Math.round(usdc * 10 ** USDC_DECIMALS), USDC_DECIMALS),
    );
  }
  const sig = await sendAndConfirmTransaction(conn, tx, [keypair], { commitment: "confirmed" });
  const bal = (await conn.getBalance(to)) / LAMPORTS_PER_SOL;
  console.log(`sent ${sol} SOL and ${usdc} mUSDC to ${to.toBase58()} (now ${bal.toFixed(3)} SOL) ${sig}`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
