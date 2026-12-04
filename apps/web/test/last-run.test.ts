import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { loadRun, saveRun } from "../src/lib/last-run.ts";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  };
});
afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("last run", () => {
  test("comes back within 15 minutes and is forgotten after", () => {
    saveRun("good", "0.0.1@1.2", 1_000);
    expect(loadRun(1_000 + 60_000)).toEqual({ kind: "good", escrowId: "0.0.1@1.2", at: 1_000 });
    expect(loadRun(1_000 + 16 * 60_000)).toBeNull();
  });

  test("bad or blocked storage gives nothing and never throws", () => {
    store.set("epitropos:last-run", "{not json");
    expect(loadRun()).toBeNull();
    (globalThis as { window?: unknown }).window = {};
    expect(() => saveRun("good", "x")).not.toThrow();
    expect(loadRun()).toBeNull();
  });
});
