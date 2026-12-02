import { describe, expect, it } from "vitest";
import { planRequests, type BarrierRequestIn } from "../src/requests";

const NOW = 1_800_000_000;
const req = (id: number, direction: "down" | "up", barrier: number, ageSecs = 3600): BarrierRequestIn => ({ id, direction, barrier, createdTs: NOW - ageSecs });
const byAction = (d: ReturnType<typeof planRequests>, a: string) => d.filter((x) => x.action === a);

describe("planRequests", () => {
  it("lists the most-requested barrier per side, grouping nearby requests", () => {
    const d = planRequests([req(1, "down", 67.5), req(2, "down", 67.6), req(3, "down", 60)], 72, [], NOW, { ...DEFAULTS, slotsPerSide: 1 });
    const list = byAction(d, "list");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ direction: "down", ids: [1, 2] });
    expect(byAction(d, "wait")[0]!.ids).toEqual([3]);
  });

  it("merges a request into an existing rung instead of duplicating it", () => {
    const d = planRequests([req(1, "down", 68.5)], 72, [{ marketPda: "M", direction: "down", barrier: 68.4 }], NOW);
    expect(d).toEqual([{ action: "merge", marketPda: "M", barrier: 68.4, ids: [1] }]);
  });

  it("doesn't merge across sides", () => {
    const d = planRequests([req(1, "up", 76)], 72, [{ marketPda: "M", direction: "down", barrier: 76 }], NOW);
    expect(byAction(d, "list")).toHaveLength(1);
  });

  it("skips requests the price has moved past or that are now out of range", () => {
    const d = planRequests([req(1, "down", 71.8), req(2, "up", 70), req(3, "down", 40)], 72, [], NOW);
    expect(byAction(d, "skip").map((x) => x.ids[0]).sort()).toEqual([1, 2, 3]);
  });

  it("expires unlisted requests after two days, keeps newer ones waiting", () => {
    const old = 3 * 86_400;
    const d = planRequests([req(1, "down", 67), req(2, "down", 64, old), req(3, "down", 61)], 72, [], NOW, { ...DEFAULTS, slotsPerSide: 1 });
    expect(byAction(d, "list")[0]!.ids).toEqual([1]);
    expect(byAction(d, "skip")[0]!.ids).toEqual([2]);
    expect(byAction(d, "wait")[0]!.ids).toEqual([3]);
  });

  it("breaks ties by the earliest request", () => {
    const d = planRequests([req(1, "up", 80, 100), req(2, "up", 85, 5000)], 72, [], NOW, { ...DEFAULTS, slotsPerSide: 1 });
    expect(byAction(d, "list")[0]!.ids).toEqual([2]);
  });
});

import { DEFAULT_REQUEST_RULES as DEFAULTS } from "../src/requests";
