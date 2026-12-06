// Cloudflare Worker, cron "* * * * *": read Pyth on-chain, store samples,
// and every 10 minutes start the keeper workflow on GitHub. If a sample
// crosses a live market's barrier, it starts the keeper at once, so a touched
// pool is closed in a minute or two instead of waiting for the next 10-minute run.
import { readFeeds, type Sample } from "./pyth";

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
  // 16:10 creates the ladder; 17:15–20:15 fill rungs skipped for lack of mUSDC.
  if ((h === 16 && m === 10) || (h >= 17 && h <= 20 && m === 15)) return "create-ladder";
  if (m % 10 === 0) return "resolve";
  return null;
}

async function dispatchKeeper(env: Env, task: string, label = task): Promise<void> {
  if (!env.KEEPER_DISPATCH_TOKEN) return record(env, label, 0, "KEEPER_DISPATCH_TOKEN not set");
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
  await record(env, label, res.status, res.status === 204 ? null : (await res.text()).slice(0, 500));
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

interface LiveMarket { barrier: number; direction: "down" | "up"; asset: string; open_ts: number }

/** True if any sample is at or past a live market's barrier. */
export function crossesBarrier(samples: Pick<Sample, "asset" | "ts" | "price">[], markets: LiveMarket[]): boolean {
  return samples.some((s) =>
    markets.some((m) => m.asset === s.asset && s.ts >= m.open_ts && (m.direction === "down" ? s.price <= m.barrier : s.price >= m.barrier)),
  );
}

async function supa<T>(env: Env, path: string): Promise<T> {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
  });
  if (!res.ok) throw new Error(`supabase ${res.status}`);
  return res.json() as Promise<T>;
}

/**
 * Start the keeper now if this minute's samples touch a live barrier. The
 * keeper re-checks the touch with its own rules, so a false start only runs an
 * idempotent pass early. Once it marks the market touched it leaves "open",
 * so this stops firing; the 3-minute guard (on touch starts only, logged as
 * "resolve:touch") covers the run's queue time.
 */
async function closeOnTouch(env: Env, samples: Sample[], scheduled: string | null): Promise<void> {
  if (!samples.length || scheduled === "resolve") return;
  const now = Math.floor(Date.now() / 1000);
  const live = await supa<LiveMarket[]>(env, `markets?status=eq.open&end_ts=gt.${now}&select=barrier,direction,asset,open_ts`);
  if (!crossesBarrier(samples, live)) return;
  const since = new Date(Date.now() - 3 * 60_000).toISOString();
  const recent = await supa<unknown[]>(env, `keeper_dispatches?task=eq.resolve:touch&at=gt.${since}&select=id&limit=1`);
  if (recent.length) return;
  await dispatchKeeper(env, "resolve", "resolve:touch");
}

// Pyth's sponsored heartbeat is ~60 s, so a cron tick can see the same update
// twice. Duplicate (asset, ts) rows are ignored by the primary key.
async function tick(env: Env): Promise<{ samples: Sample[]; errors: string[] }> {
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
  return { samples, errors };
}

export default {
  async scheduled(c: ScheduledController, env: Env, ctx: ExecutionContext) {
    const task = keeperTask(new Date(c.scheduledTime));
    ctx.waitUntil(
      tick(env).then(async (r) => {
        if (r.errors.length) console.error("sampler", r.errors);
        await closeOnTouch(env, r.samples, task).catch((e) => record(env, "resolve:touch", -1, `touch check: ${String(e)}`));
      }),
    );
    if (task) ctx.waitUntil(dispatchKeeper(env, task).catch((e) => record(env, task, -1, String(e))));
  },
  // No public trigger: test locally with `wrangler dev --test-scheduled`.
  async fetch() {
    return new Response("tripwire sampler", { status: 200 });
  },
};
