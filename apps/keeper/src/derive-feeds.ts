// Prints the Pyth sponsored price feed accounts (shards 0 and 7) used by the sampler.
// Run: pnpm tsx src/derive-feeds.ts
import { PublicKey } from "@solana/web3.js";

const PUSH_ORACLE = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const FEEDS = {
  SOL: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  ETH: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
};
const SHARDS = [0, 7];
for (const [asset, feedId] of Object.entries(FEEDS)) {
  for (const shard of SHARDS) {
    const seed = Buffer.alloc(2);
    seed.writeUInt16LE(shard);
    const [pda] = PublicKey.findProgramAddressSync([seed, Buffer.from(feedId, "hex")], PUSH_ORACLE);
    console.log(asset, `shard ${shard}`, pda.toBase58());
  }
}
