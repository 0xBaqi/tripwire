// Dependency-free reader for Pyth sponsored price feed accounts (PriceUpdateV2).
// No web3.js: the Worker free plan allows 10 ms CPU per invocation, and a full
// tick here measures ~16 µs.

// Sponsored feed addresses are PDAs of the Push Oracle program, but the
// PriceUpdateV2 accounts themselves are owned by the Pyth Solana Receiver.
export const PYTH_PUSH_ORACLE = "pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT";
export const PYTH_RECEIVER = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";

/**
 * Sponsored accounts per feed, by shard (see apps/keeper/src/derive-feeds.ts).
 * Shards are written by different pushers and any of them can stall (ETH
 * shard 0 went quiet in Nov 2026 while shard 7 kept updating), so every tick
 * reads all listed shards and keeps the newest fully verified update. Every
 * shard is written through the Receiver with full Wormhole verification, so
 * trust is the same whichever shard wins.
 */
export const FEEDS = {
  SOL: { feedId: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", accounts: ["7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE", "ES2Q48KYND5GKYynzJT8RUm3kzwru1stmHnPNyrdhASn"] },
  BTC: { feedId: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", accounts: ["4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo", "GJ2bfPSgXcEBWMfuFXicboWqWf75Xy4dESX36ojBciNV"] },
  ETH: { feedId: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace", accounts: ["42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC", "6YhCw6hZwkQQ22MtYeXn7zLwGRKqM1AUCTLkSiMpuuA9"] },
} as const;
export type FeedAsset = keyof typeof FEEDS;

export interface PriceUpdate {
  feedId: string;
  verified: boolean;
  price: number;
  conf: number;
  publishTime: number;
  postedSlot: number;
}

export function decodePriceUpdateV2(b64: string): PriceUpdate {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const dv = new DataView(u8.buffer);
  let o = 8 + 32; // anchor discriminator + write_authority
  const level = u8[o];
  o += level === 0 ? 2 : 1; // Partial { num_signatures: u8 } | Full
  let feedId = "";
  for (let i = 0; i < 32; i++) feedId += u8[o + i]!.toString(16).padStart(2, "0");
  o += 32;
  const price = dv.getBigInt64(o, true); o += 8;
  const conf = dv.getBigUint64(o, true); o += 8;
  const expo = dv.getInt32(o, true); o += 4;
  const publishTime = Number(dv.getBigInt64(o, true)); o += 8;
  o += 8 + 8 + 8; // prev_publish_time, ema_price, ema_conf
  const postedSlot = Number(dv.getBigUint64(o, true));
  const scale = 10 ** expo;
  return { feedId, verified: level === 1, price: Number(price) * scale, conf: Number(conf) * scale, publishTime, postedSlot };
}

export interface Sample {
  asset: FeedAsset;
  ts: number;
  price: number;
  conf: number;
  posted_slot: number;
  account: string;
}

/** One batched RPC call for all feeds and shards. Rejects accounts that fail validation. */
export async function readFeeds(rpcUrl: string): Promise<{ samples: Sample[]; errors: string[] }> {
  const assets = Object.keys(FEEDS) as FeedAsset[];
  const slots = assets.flatMap((asset) => FEEDS[asset].accounts.map((account) => ({ asset, account })));
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getMultipleAccounts",
      params: [slots.map((s) => s.account), { encoding: "base64", commitment: "confirmed" }],
    }),
  });
  if (!res.ok) throw new Error(`rpc ${res.status}`);
  const body = (await res.json()) as { result?: { value: ({ owner: string; data: [string, string] } | null)[] }; error?: unknown };
  if (!body.result) throw new Error(`rpc error ${JSON.stringify(body.error)}`);

  const best = new Map<FeedAsset, Sample>();
  const errors: string[] = [];
  body.result.value.forEach((acct, i) => {
    const { asset, account } = slots[i]!;
    const tag = `${asset} ${account.slice(0, 4)}`;
    if (!acct) return; // shard not created for this feed; "no valid shard" below catches total loss
    if (acct.owner !== PYTH_RECEIVER) return void errors.push(`${tag}: bad owner ${acct.owner}`);
    const d = decodePriceUpdateV2(acct.data[0]);
    if (d.feedId !== FEEDS[asset].feedId) return void errors.push(`${tag}: feed id mismatch`);
    if (!d.verified) return void errors.push(`${tag}: partially verified update`);
    const prev = best.get(asset);
    if (!prev || d.publishTime > prev.ts) {
      best.set(asset, { asset, ts: d.publishTime, price: d.price, conf: d.conf, posted_slot: d.postedSlot, account });
    }
  });
  for (const asset of assets) if (!best.has(asset)) errors.push(`${asset}: no valid shard`);
  return { samples: [...best.values()], errors };
}
