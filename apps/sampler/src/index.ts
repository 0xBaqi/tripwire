// Cloudflare Worker, cron "* * * * *": read Pyth on-chain, store samples,
// and every 10 minutes start the keeper workflow on GitHub.
import { readFeeds } from "./pyth";

export interface Env {
  MAINNET_READ_RPC_URL: string; // OrbitFlare (secret)
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string; // secret
  /** Fine-grained GitHub token, tripwire repo only, Actions read/write (secret). Optional. */
  KEEPER_DISPATCH_TOKEN?: string;
}

const KEEPER_WORKFLOW = "https://api.github.com/repos/0xBaqi/tripwire/actions/workflows/keeper.yml/dispatches";

/**
 * Which keeper task to start at this minute (UTC), if any. Mirrors the cron
 * lines in keeper.yml. GitHub's own scheduler never fired for this repo and
 * drops runs under load, so settlement must not depend on it. Running both is
 * safe: the workflow's concurrency group queues runs and every task is
 * idempotent.
 */
export function keeperTask(d: Date): "resolve" | "create-ladder" | null {
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  if ((h === 16 && m === 10) || ((h === 17 || h === 18) && m === 15)) return "create-ladder";
  if (m % 10 === 0) return "resolve";
  return null;
}

async function dispatchKeeper(env: Env, task: string): Promise<void> {
  if (!env.KEEPER_DISPATCH_TOKEN) return record(env, task, 0, "KEEPER_DISPATCH_TOKEN not set");
  const res = await fetch(KEEPER_WORKFLOW, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.KEEPER_DISPATCH_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "tripwire-sampler",
      "content-type": "application/json",
    },
    body: JSON.stringify({ ref: "main", inputs: { task } }),
  });
  await record(env, task, res.status, res.status === 204 ? null : (await res.text()).slice(0, 500));
}

/** Store each dispatch result in Supabase: Worker logs aren't visible elsewhere. */
async function record(env: Env, task: string, status: number, detail: string | null): Promise<void> {
  await fetch(`${env.SUPABASE_URL}/rest/v1/keeper_dispatches`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "content-type": "application/json",
      prefer: "return=minimal",
    },
    body: JSON.stringify({ task, status, detail }),
  });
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
  async scheduled(c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      tick(env).then((r) => {
        if (r.errors.length) console.error("sampler", r.errors);
      }),
    );
    const task = keeperTask(new Date(c.scheduledTime));
    if (task) ctx.waitUntil(dispatchKeeper(env, task).catch((e) => record(env, task, -1, String(e))));
  },
  // No public trigger: test locally with `wrangler dev --test-scheduled`.
  async fetch() {
    return new Response("tripwire sampler", { status: 200 });
  },
};
