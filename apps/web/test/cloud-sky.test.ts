import { describe, expect, test } from "bun:test";
import { makeCloud, nextGapMs, openingSky, SKY } from "../src/lib/cloud-sky.ts";

// A small seeded generator so the tests are repeatable.
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

describe("cloud sky", () => {
  test("the opening sky has clouds already partway across, each in its own band", () => {
    const sky = openingSky(seeded(1));
    expect(sky.length).toBeGreaterThanOrEqual(SKY.min);
    expect(new Set(sky.map((c) => c.band)).size).toBe(sky.length);
    expect(sky.every((c) => c.delayS < 0)).toBe(true);
  });

  test("a new cloud never shares a band and never pushes the sky past its maximum", () => {
    const r = seeded(7);
    const sky = openingSky(r);
    let id = 10;
    for (let c = makeCloud(id++, sky, r); c; c = makeCloud(id++, sky, r)) sky.push(c);
    expect(sky).toHaveLength(SKY.max);
    expect(new Set(sky.map((c) => c.band)).size).toBe(SKY.max);
    expect(makeCloud(99, sky, r)).toBeNull();
  });

  test("every cloud stays within its size, speed and opacity limits", () => {
    const r = seeded(3);
    for (let i = 0; i < 200; i++) {
      const c = makeCloud(i, [], r);
      if (!c) throw new Error("an empty sky must accept a cloud");
      expect(c.widthVw).toBeGreaterThanOrEqual(SKY.widthVw[0]);
      expect(c.widthVw).toBeLessThanOrEqual(SKY.widthVw[1]);
      expect(c.durationS).toBeGreaterThanOrEqual(SKY.durationS[0]);
      expect(c.durationS).toBeLessThanOrEqual(SKY.durationS[1]);
      expect(c.opacity).toBeGreaterThanOrEqual(SKY.opacity[0]);
      expect(c.opacity).toBeLessThanOrEqual(SKY.opacity[1]);
    }
  });

  test("the next cloud comes at once below the minimum and never at the maximum", () => {
    const r = seeded(5);
    expect(nextGapMs(SKY.min - 1, r)).toBe(0);
    expect(nextGapMs(SKY.max, r)).toBeNull();
    const gap = nextGapMs(SKY.min, r) ?? -1;
    expect(gap).toBeGreaterThanOrEqual(SKY.gapMs[0]);
    expect(gap).toBeLessThanOrEqual(SKY.gapMs[1]);
  });
});
