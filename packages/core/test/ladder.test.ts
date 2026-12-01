import { describe, expect, it } from "vitest";
import { buildLadder, decodeMarketName, encodeMarketName } from "../src/ladder.js";

describe("ladder", () => {
  const end = Date.parse("2026-12-05T16:00:00Z") / 1000;

  it("builds -5/-10/-15 rungs below reference", () => {
    const l = buildLadder("SOL", 150, end - 86_400, end);
    expect(l.map((r) => r.barrier)).toEqual([142.5, 135, 127.5]);
    expect(l.every((r) => r.direction === "down")).toBe(true);
  });

  it("round-trips names within 64 bytes, including BTC", () => {
    for (const r of [...buildLadder("SOL", 150, 0, end), ...buildLadder("BTC", 97_123, 0, end)]) {
      const name = encodeMarketName(r);
      expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(64);
      expect(decodeMarketName(name)).toEqual({ asset: r.asset, barrier: r.barrier, direction: r.direction, endTs: end });
    }
    expect(encodeMarketName({ asset: "SOL", barrier: 142.5, direction: "down", endTs: end })).toBe("TW:SOL<=142.5:2026-12-05T16:00Z");
  });

  it("ignores foreign markets", () => {
    expect(decodeMarketName("Will X ship?")).toBeNull();
  });
});
