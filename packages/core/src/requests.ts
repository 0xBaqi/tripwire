import { roundBarrier } from "./ladder";

/** A user's request for a barrier in the next daily ladder. */
export interface BarrierRequestIn {
  id: number;
  direction: "down" | "up";
  barrier: number;
  createdTs: number;
}

export interface ExistingRung {
  marketPda: string;
  direction: "down" | "up";
  barrier: number;
}

export type RequestDecision =
  | { action: "list"; direction: "down" | "up"; barrier: number; ids: number[] }
  | { action: "merge"; marketPda: string; barrier: number; ids: number[] }
  | { action: "skip"; note: string; ids: number[] }
  | { action: "wait"; ids: number[] };

export interface RequestRules {
  slotsPerSide: number; // requested barriers listed per side per ladder
  minPct: number; // closer than this to spot is not a useful barrier
  maxPct: number; // farther than this is out of range
  mergePct: number; // this close to an existing rung counts as the same barrier
  bucketPct: number; // requests this close together are grouped
  maxAgeSecs: number; // unlisted requests expire after this
}

export const DEFAULT_REQUEST_RULES: RequestRules = {
  slotsPerSide: 2,
  minPct: 1,
  maxPct: 30,
  mergePct: 1,
  bucketPct: 0.5,
  maxAgeSecs: 2 * 86_400,
};

/**
 * Decide what the next ladder does with pending requests. Requests are grouped
 * into buckets of `bucketPct` of the reference price; the most-requested
 * buckets on each side are listed, ties going to the earliest request. A bucket
 * next to an existing rung is merged into it rather than duplicated, and one
 * the price has moved past is skipped. Requests older than `maxAgeSecs` expire
 * without competing; everything else waits for a later ladder.
 */
export function planRequests(
  requests: readonly BarrierRequestIn[],
  refPrice: number,
  existing: readonly ExistingRung[],
  nowTs: number,
  rules: RequestRules = DEFAULT_REQUEST_RULES,
): RequestDecision[] {
  const pctOf = (b: number) => (b / refPrice - 1) * 100;
  const out: RequestDecision[] = [];
  const expired = requests.filter((r) => nowTs - r.createdTs > rules.maxAgeSecs);
  if (expired.length) out.push({ action: "skip", note: "expired before enough people asked for it", ids: expired.map((r) => r.id) });
  const buckets = new Map<string, BarrierRequestIn[]>();
  for (const r of requests) {
    if (nowTs - r.createdTs > rules.maxAgeSecs) continue;
    const key = `${r.direction}:${Math.round(pctOf(r.barrier) / rules.bucketPct)}`;
    buckets.set(key, [...(buckets.get(key) ?? []), r]);
  }

  const candidates: { direction: "down" | "up"; barrier: number; group: BarrierRequestIn[] }[] = [];
  for (const group of buckets.values()) {
    const ids = group.map((r) => r.id);
    const direction = group[0]!.direction;
    const barrier = roundBarrier(group.reduce((s, r) => s + r.barrier, 0) / group.length);
    const pct = pctOf(barrier);
    const wrongSide = direction === "down" ? pct > -rules.minPct : pct < rules.minPct;
    if (wrongSide) {
      out.push({ action: "skip", note: "SOL already moved past or too close to it", ids });
      continue;
    }
    if (Math.abs(pct) > rules.maxPct) {
      out.push({ action: "skip", note: `more than ${rules.maxPct}% from the price`, ids });
      continue;
    }
    const near = existing.find((m) => m.direction === direction && Math.abs(pctOf(m.barrier) - pct) <= rules.mergePct);
    if (near) {
      out.push({ action: "merge", marketPda: near.marketPda, barrier: near.barrier, ids });
      continue;
    }
    candidates.push({ direction, barrier, group });
  }

  const rank = (a: (typeof candidates)[number], b: (typeof candidates)[number]) =>
    b.group.length - a.group.length || Math.min(...a.group.map((r) => r.createdTs)) - Math.min(...b.group.map((r) => r.createdTs));
  for (const direction of ["down", "up"] as const) {
    const side = candidates.filter((c) => c.direction === direction).sort(rank);
    side.forEach((c, i) => {
      const ids = c.group.map((r) => r.id);
      out.push(i < rules.slotsPerSide ? { action: "list", direction, barrier: c.barrier, ids } : { action: "wait", ids });
    });
  }
  return out;
}
