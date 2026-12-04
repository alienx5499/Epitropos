import { describe, expect, test } from "bun:test";
import { type Cloud, makeCloud, nextGapMs, openingSky, SKY } from "../src/lib/cloud-sky.ts";

// A small seeded generator so the tests are repeatable.
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

const nearWidth = (sky: readonly Cloud[]) =>
  sky.filter((c) => c.layer === "near").reduce((sum, c) => sum + c.widthVw, 0);

const fill = (r: () => number, sky: Cloud[], id = 100) => {
  for (let c = makeCloud(id++, sky, r); c; c = makeCloud(id++, sky, r)) sky.push(c);
  return sky;
};

describe("cloud sky", () => {
  test("the opening sky has four or five clouds already partway across", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const sky = openingSky(seeded(seed));
      expect(sky.length).toBeGreaterThanOrEqual(4);
      expect(sky.length).toBeLessThanOrEqual(5);
      expect(sky.every((c) => c.delayS < 0)).toBe(true);
    }
  });

  test("no layer ever uses a height band twice, and the sky never passes six clouds", () => {
    for (let seed = 1; seed <= 100; seed++) {
      const r = seeded(seed);
      const sky = fill(r, openingSky(r));
      expect(sky.length).toBeGreaterThanOrEqual(SKY.min);
      expect(sky.length).toBeLessThanOrEqual(SKY.max);
      const keys = sky.map((c) => `${c.layer}:${c.band}`);
      expect(new Set(keys).size).toBe(keys.length);
      expect(makeCloud(999, sky, r)).toBeNull();
    }
  });

  test("near clouds together never cover more than half the sky width", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = seeded(seed);
      const sky = fill(r, openingSky(r));
      expect(nearWidth(sky)).toBeLessThanOrEqual(SKY.nearWidthVw);
    }
  });

  test("every cloud stays within its layer's size, speed and opacity limits", () => {
    const r = seeded(3);
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const c = makeCloud(i, [], r);
      if (!c) throw new Error("an empty sky must accept a cloud");
      seen.add(c.layer);
      const rule = SKY.layers[c.layer];
      expect(rule.sprites).toContain(c.sprite);
      expect(c.widthVw).toBeGreaterThanOrEqual(rule.widthVw[0]);
      expect(c.widthVw).toBeLessThanOrEqual(rule.widthVw[1]);
      expect(c.durationS).toBeGreaterThanOrEqual(rule.durationS[0]);
      expect(c.durationS).toBeLessThanOrEqual(rule.durationS[1]);
      expect(c.opacity).toBeGreaterThanOrEqual(rule.opacity[0]);
      expect(c.opacity).toBeLessThanOrEqual(rule.opacity[1]);
    }
    expect([...seen].sort()).toEqual(["far", "middle", "near"]);
  });

  test("far clouds are fainter, slower and smaller than near ones", () => {
    const { far, middle, near } = SKY.layers;
    expect(far.opacity[1]).toBeLessThan(middle.opacity[1]);
    expect(middle.opacity[1]).toBeLessThanOrEqual(near.opacity[1]);
    expect(far.durationS[0]).toBeGreaterThanOrEqual(middle.durationS[1]);
    expect(middle.durationS[0]).toBeGreaterThan(near.durationS[0]);
    expect(middle.durationS[1]).toBeGreaterThan(near.durationS[1]);
    expect(far.widthVw[1]).toBeLessThanOrEqual(middle.widthVw[0]);
    expect(SKY.order).toEqual(["far", "middle", "near"]);
  });

  test("the same shape is never drawn twice in a row", () => {
    const r = seeded(11);
    for (let i = 0; i < 300; i++) {
      const first = makeCloud(i, [], r);
      const second = makeCloud(i, [], r, 0, first?.sprite);
      expect(second?.sprite).not.toBe(first?.sprite);
    }
    const sky = openingSky(r);
    for (const [i, c] of sky.entries()) expect(c.sprite).not.toBe(sky[i - 1]?.sprite);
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
