import { describe, expect, test } from "bun:test";
import { parseServerTiming, summarize } from "./bench-stats.ts";

describe("summarize", () => {
  test("nearest-rank p50 and p95 with min and max", () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(summarize(xs)).toEqual({ n: 100, p50: 50, p95: 95, min: 1, max: 100 });
  });

  test("an empty list has no numbers to report", () => {
    expect(summarize([])).toBe(null);
  });
});

describe("parseServerTiming", () => {
  test("reads each metric's duration", () => {
    expect(parseServerTiming("ens;dur=0.4, settle;dur=3120.5, parallel;dur=4012.0")).toEqual({
      ens: 0.4,
      settle: 3120.5,
      parallel: 4012,
    });
  });
});
