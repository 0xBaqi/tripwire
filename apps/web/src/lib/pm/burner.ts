// Adapted from PREDICT's burner kit (https://predict-pm-amm.dev/burner/, MIT).
/**
 * Burner wallets for pm-AMM devnet apps: your users trade in one tap, with no
 * wallet extension and no devnet setup.
 *
 * On first load, a keypair is created in the browser (localStorage) and funded
 * by the pm-AMM faucet (1,000 mUSDC + a little devnet SOL for fees). The
 * returned client signs with it directly — no popups.
 *
 * DEVNET ONLY: the secret key lives in localStorage. Never use this pattern
 * with real funds; for mainnet, use a real wallet or an embedded-wallet
 * provider.
 *
 * Deps: @pm-amm/sdk @solana/web3.js @anchor-lang/core @solana/spl-token bs58
 */
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";
import { CLUSTER } from "../cluster";

export const DEVNET = {
  rpc: CLUSTER.rpc,
  programId: CLUSTER.programId,
  usdcMint: CLUSTER.usdcMint,
  faucetUrl: CLUSTER.faucetUrl ?? "",
};

/** A localStorage key must never hold real funds. */
export const burnerAllowed = CLUSTER.name === "devnet" && !!CLUSTER.faucetUrl;

/** Change it per app so two apps on the same domain don't share a wallet. */
const DEFAULT_KEY = "tripwire-burner";

// ---- storage -------------------------------------------------------------

/** The saved burner, or a new one (saved immediately). Browser only. */
export function loadOrCreateBurner(storageKey = DEFAULT_KEY): Keypair {
  if (!burnerAllowed) throw new Error("burner wallets are devnet-only");
  const saved = localStorage.getItem(storageKey);
  if (saved) {
    try {
      return Keypair.fromSecretKey(bs58.decode(saved));
    } catch {
      // corrupted entry: fall through and replace it
    }
  }
  const kp = Keypair.generate();
  localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

/** Base58 secret key: importable in Phantom / Solflare, or on another device. */
export function exportBurner(storageKey = DEFAULT_KEY): string | null {
  return localStorage.getItem(storageKey);
}

/** Replace the burner with an exported one. Throws on an invalid key. */
export function importBurner(secretBase58: string, storageKey = DEFAULT_KEY): Keypair {
  const kp = Keypair.fromSecretKey(bs58.decode(secretBase58.trim()));
  localStorage.setItem(storageKey, bs58.encode(kp.secretKey));
  return kp;
}

/** Forget the burner (a fresh one is created on the next load). */
export function resetBurner(storageKey = DEFAULT_KEY): void {
  localStorage.removeItem(storageKey);
}

// ---- balances & funding ---------------------------------------------------

export interface Balances {
  sol: number;
  usdc: number;
}

export async function getBalances(connection: Connection, owner: PublicKey): Promise<Balances> {
  const ata = getAssociatedTokenAddressSync(DEVNET.usdcMint, owner);
  const [lamports, usdc] = await Promise.all([
    connection.getBalance(owner),
    connection
      .getTokenAccountBalance(ata)
      .then((b) => Number(b.value.uiAmount ?? 0))
      .catch(() => 0), // no token account yet
  ]);
  return { sol: lamports / LAMPORTS_PER_SOL, usdc };
}

export type FundResult =
  | { funded: true; signature: string; usdc: number; sol: number }
  | { funded: false; reason: string; retryAfterSecs?: number };

/**
 * Ask the faucet for mUSDC (+ devnet SOL for fees) as a "player" wallet.
 * Never throws: a refusal (e.g. 1 claim per wallet per hour) comes back as
 * `{ funded: false, reason }` so the UI can show it.
 */
export async function fundBurner(connection: Connection, owner: PublicKey): Promise<FundResult> {
  try {
    const res = await fetch(DEVNET.faucetUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58(), role: "player" }),
    });
    const body = await res.json();
    if (!res.ok) {
      const retry = Number(res.headers.get("Retry-After")) || undefined;
      const refused: FundResult = { funded: false, reason: body.error ?? `faucet ${res.status}`, retryAfterSecs: retry };
      // Tripwire change: PREDICT's faucet has a daily cap shared by every project,
      // and can be down entirely. On any refusal or outage, a never-funded wallet
      // gets a smaller amount from Tripwire's sponsor instead.
      const backup = await fundFromSponsor(connection, owner);
      if (backup) return backup;
      return refused;
    }
    await connection.confirmTransaction(body.signature, "confirmed");
    return { funded: true, signature: body.signature, usdc: body.amount, sol: body.sol ?? 0 };
  } catch (e) {
    // fetch() only throws on network / CORS failures, with a cryptic message.
    // PREDICT's faucet is down or blocked: try Tripwire's backup before giving up.
    const backup = await fundFromSponsor(connection, owner);
    if (backup) return backup;
    const msg = e instanceof Error ? e.message : String(e);
    return { funded: false, reason: `faucet unreachable (${msg})` };
  }
}

/** Tripwire's backup faucet (app/api/fund). Null when it can't help, so the original refusal shows. */
async function fundFromSponsor(connection: Connection, owner: PublicKey): Promise<FundResult | null> {
  try {
    const res = await fetch("/api/fund", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58() }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { signature: string; amount: number; sol: number };
    await connection.confirmTransaction(body.signature, "confirmed");
    return { funded: true, signature: body.signature, usdc: body.amount, sol: body.sol };
  } catch {
    return null;
  }
}

/** Below these, `ensureFunded` asks the faucet for a top-up. */
export const LOW = { sol: 0.003, usdc: 10 };

/** Fund the wallet if it is low on SOL or mUSDC. */
export async function ensureFunded(connection: Connection, owner: PublicKey) {
  let balances = await getBalances(connection, owner);
  let fund: FundResult | null = null;
  if (balances.usdc < LOW.usdc) {
    fund = await fundBurner(connection, owner);
    if (fund.funded) balances = await getBalances(connection, owner);
  }
  // Tripwire change: PREDICT's faucet skips SOL when its reserve is low, so
  // top up fees from Tripwire's own devnet gas drip (app/api/gas).
  if (balances.sol < LOW.sol && balances.usdc > 0) {
    const gas = await requestGas(owner);
    if (gas.ok) balances = await getBalances(connection, owner);
    else if (!fund || fund.funded) fund = { funded: false, reason: gas.reason };
  }
  return { balances, fund };
}

async function requestGas(owner: PublicKey): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const res = await fetch("/api/gas", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: owner.toBase58() }),
    });
    const body = (await res.json()) as { error?: string };
    return res.ok ? { ok: true } : { ok: false, reason: body.error ?? `gas ${res.status}` };
  } catch (e) {
    return { ok: false, reason: `gas drip unreachable (${e instanceof Error ? e.message : String(e)})` };
  }
}

// ---- signing client -------------------------------------------------------

/** Anchor wallet interface backed by a local keypair (signs without popups). */
export function keypairWallet(kp: Keypair) {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => sign(tx),
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) =>
      txs.map(sign),
  };
}

/** A pm-AMM client that signs with the burner. */
export function createBurnerClient(connection: Connection, kp: Keypair): PmAmmClient {
  const provider = new AnchorProvider(connection, keypairWallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, DEVNET.programId, DEVNET.usdcMint);
}
