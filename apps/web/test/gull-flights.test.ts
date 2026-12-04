import { describe, expect, test } from "bun:test";
import {
  birdsOnScreen,
  type Flight,
  GULLS,
  nextGapMs,
  planFlight,
} from "../src/lib/gull-flights.ts";

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

describe("gull flights", () => {
  test("never more than the cap up, and a full sky plans nothing", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = seeded(seed);
      const sky: Flight[] = [];
      for (let i = 0; i < 20; i++) {
        const f = planFlight(i, sky, r);
        if (f) sky.push(f);
        expect(birdsOnScreen(sky)).toBeLessThanOrEqual(GULLS.max);
      }
      expect(birdsOnScreen(sky)).toBe(GULLS.max);
      expect(planFlight(99, sky, r)).toBeNull();
    }
  });

  test("a flock is two to four birds trailing the leader on both sides", () => {
    const r = seeded(7);
    const flocks = Array.from({ length: 200 }, (_, i) => planFlight(i, [], r)).filter(
      (f): f is Flight => !!f && f.birds.length > 1,
    );
    expect(flocks.length).toBeGreaterThan(20);
    for (const f of flocks) {
      expect(f.birds.length).toBeLessThanOrEqual(4);
      expect(f.birds[0]?.dx).toBe(0);
      expect(f.birds.slice(1).every((b) => b.dx > 0)).toBe(true);
      expect(f.birds[1]?.dy).toBeLessThan(0);
    }
  });

  test("farther gulls are smaller, higher and slower", () => {
    const r = seeded(3);
    const [far, near] = Array.from({ length: 300 }, (_, i) => planFlight(i, [], r))
      .filter((f): f is Flight => !!f)
      .sort((a, b) => b.depth - a.depth)
      .filter((_, i, all) => i === 0 || i === all.length - 1);
    expect(far?.widthRem).toBeLessThan(near?.widthRem ?? 0);
    expect(far?.durationS).toBeGreaterThan(near?.durationS ?? 0);
    expect(far?.topPct).toBeLessThan(near?.topPct ?? 0);
  });

  test("gaps stay inside their spans", () => {
    const r = seeded(5);
    for (let i = 0; i < 50; i++) {
      expect(nextGapMs(true, r)).toBeGreaterThanOrEqual(GULLS.firstMs[0]);
      expect(nextGapMs(false, r)).toBeLessThanOrEqual(GULLS.gapMs[1]);
    }
  });
});
