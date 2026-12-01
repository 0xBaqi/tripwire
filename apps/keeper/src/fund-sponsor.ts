// Top up the web app's devnet gas sponsor (app/api/gas) from the keeper.
// The sponsor is a separate wallet so the drip can never spend keeper funds
// beyond what is sent here.
//
//   SPONSOR_PUBKEY=... FUND_SOL=3 pnpm fund-sponsor
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { devnetClient, need } from "./env";

const MAX_SOL = 5;

async function main() {
  const to = new PublicKey(need("SPONSOR_PUBKEY"));
  const sol = Number(process.env.FUND_SOL ?? "3");
  if (!(sol > 0 && sol <= MAX_SOL)) throw new Error(`FUND_SOL must be in (0, ${MAX_SOL}]`);
  const { conn, keypair } = await devnetClient(); // refuses anything but devnet
  const tx = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: keypair.publicKey, toPubkey: to, lamports: Math.round(sol * LAMPORTS_PER_SOL) }),
  );
  const sig = await sendAndConfirmTransaction(conn, tx, [keypair], { commitment: "confirmed" });
  const bal = (await conn.getBalance(to)) / LAMPORTS_PER_SOL;
  console.log(`sent ${sol} SOL to ${to.toBase58()} (now ${bal.toFixed(3)} SOL) ${sig}`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
