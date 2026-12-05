import { describe, expect, test } from "bun:test";
import { TtlCache } from "../../src/infrastructure/cache/ttl-cache.ts";

const clock = () => {
  let t = 0;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
};

describe("TtlCache", () => {
  test("serves a value until its ttl passes, then loads again", async () => {
    const c = clock();
    const cache = new TtlCache<string, number>({ ttlMs: 1000, max: 10, now: c.now });
    let loads = 0;
    const load = async () => ++loads;
    expect(await cache.remember("a", load)).toBe(1);
    c.advance(999);
    expect(await cache.remember("a", load)).toBe(1);
    c.advance(1);
    expect(await cache.remember("a", load)).toBe(2);
  });

  test("concurrent callers share one load", async () => {
    const cache = new TtlCache<string, number>({ ttlMs: 1000, max: 10 });
    let loads = 0;
    const load = async () => {
      await Promise.resolve();
      return ++loads;
    };
    expect(await Promise.all([cache.remember("a", load), cache.remember("a", load)])).toEqual([
      1, 1,
    ]);
  });

  test("a failed load is not kept", async () => {
    const cache = new TtlCache<string, number>({ ttlMs: 1000, max: 10 });
    await expect(
      cache.remember("a", async () => {
        throw new Error("down");
      }),
    ).rejects.toThrow("down");
    expect(await cache.remember("a", async () => 7)).toBe(7);
  });

  test("a null ttl keeps the entry, and ttlFor can shorten one answer", async () => {
    const c = clock();
    const cache = new TtlCache<string, string | null>({ ttlMs: null, max: 10, now: c.now });
    await cache.remember(
      "known",
      async () => "x",
      (v) => (v === null ? 10 : null),
    );
    await cache.remember(
      "miss",
      async () => null,
      (v) => (v === null ? 10 : null),
    );
    c.advance(1_000_000);
    expect(cache.peek("known")).toBe("x");
    expect(cache.peek("miss")).toBeUndefined();
  });

  test("the oldest entry goes when the size bound is reached", () => {
    const cache = new TtlCache<string, number>({ ttlMs: null, max: 2 });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect([cache.peek("a"), cache.peek("b"), cache.peek("c")]).toEqual([undefined, 2, 3]);
  });
});
