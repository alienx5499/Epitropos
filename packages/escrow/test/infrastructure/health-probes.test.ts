import { describe, expect, test } from "bun:test";
import { FixedClock } from "@epitropos/testing";
import { EnsProbe } from "../../src/infrastructure/ens/ens-probe.ts";
import type { PromiseRead } from "../../src/infrastructure/ens/ens-resolver.ts";
import { MirrorProbe } from "../../src/infrastructure/hedera/mirror-probe.ts";
import { TachiProbe } from "../../src/infrastructure/tachi/tachi-probe.ts";

const now = new Date("2026-12-07T12:00:00Z");
const clock = new FixedClock(now);
const stamp = (secondsAgo: number) => `${now.getTime() / 1000 - secondsAgo}.000000000`;
const mirror = (stampValue: string | null) => ({
  get: async <T>() =>
    (stampValue ? { transactions: [{ consensus_timestamp: stampValue }] } : null) as T,
});

describe("MirrorProbe", () => {
  test("fresh consensus is green with a latency", async () => {
    const r = await new MirrorProbe(mirror(stamp(5)), clock).check();
    expect(r.light).toBe("green");
    expect(r.latencyMs).toBeGreaterThanOrEqual(0);
    expect(r.text).toContain("5 s");
  });

  test("old consensus is yellow, an empty answer is yellow, a failure is red", async () => {
    expect((await new MirrorProbe(mirror(stamp(600)), clock).check()).light).toBe("yellow");
    expect((await new MirrorProbe(mirror(null), clock).check()).light).toBe("yellow");
    const down = { get: async () => Promise.reject(new Error("https://m/secret")) };
    const r = await new MirrorProbe(down, clock).check();
    expect(r).toEqual({ light: "red", text: "mirror node unreachable" });
  });
});

describe("EnsProbe", () => {
  const read = (p: Partial<PromiseRead>) =>
    ({ value: { ok: true }, reputation: null, readAt: now, stale: false, ...p }) as PromiseRead;
  const probe = (r: PromiseRead | Error) =>
    new EnsProbe(
      () => ({ display: async () => (r instanceof Error ? Promise.reject(r) : r) }),
      "weather.epitropos.eth",
    );

  test("a fresh readable promise is green", async () => {
    expect((await probe(read({})).check()).light).toBe("green");
  });

  test("stale, unreadable and failing reads are yellow", async () => {
    expect((await probe(read({ stale: true })).check()).light).toBe("yellow");
    expect(
      (await probe(read({ value: { ok: false, reason: "bad_json", detail: "x" } })).check()).light,
    ).toBe("yellow");
    const r = await probe(new Error("https://sepolia.example/key")).check();
    expect(r).toEqual({ light: "yellow", text: "not answering" });
  });
});

describe("TachiProbe", () => {
  test("not configured is grey, an answering node green, a failing one yellow", async () => {
    expect(await new TachiProbe(null).check()).toEqual({ light: "grey", text: "not deployed yet" });
    expect((await new TachiProbe({ getHealth: async () => ({}) as never }).check()).light).toBe(
      "green",
    );
    const down = new TachiProbe({ getHealth: async () => Promise.reject(new Error("refused")) });
    expect(await down.check()).toEqual({ light: "yellow", text: "not answering" });
  });
});
