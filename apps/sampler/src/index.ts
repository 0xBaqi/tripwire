// Cloudflare Worker, cron "* * * * *": read Pyth on-chain, store samples.
import { readFeeds } from "./pyth";

export interface Env {
  MAINNET_READ_RPC_URL: string; // OrbitFlare (secret)
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string; // secret
}

// Pyth's sponsored heartbeat is ~60 s, so a cron tick can see the same update
// twice. Duplicate (asset, ts) rows are ignored by the primary key.
async function tick(env: Env): Promise<{ stored: number; errors: string[] }> {
  const { samples, errors } = await readFeeds(env.MAINNET_READ_RPC_URL);
  if (samples.length) {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/price_samples`, {
      method: "POST",
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        "content-type": "application/json",
        prefer: "resolution=ignore-duplicates,return=minimal",
      },
      body: JSON.stringify(samples),
    });
    if (!res.ok) errors.push(`supabase ${res.status}: ${await res.text()}`);
  }
  return { stored: samples.length, errors };
}

export default {
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      tick(env).then((r) => {
        if (r.errors.length) console.error("sampler", r.errors);
      }),
    );
  },
  // No public trigger: test locally with `wrangler dev --test-scheduled`.
  async fetch() {
    return new Response("tripwire sampler", { status: 200 });
  },
};
