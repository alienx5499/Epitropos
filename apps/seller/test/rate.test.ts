import { describe, expect, test } from "bun:test";
import { formatUsd, rateSource } from "../src/rate.ts";

const boot = new Date("2026-12-05T09:00:00Z");

const setup = () => {
  let now = boot.getTime();
  let calls = 0;
  const source = rateSource(
    async () => {
      calls++;
      return { cents: 152728n, hbars: 30000n };
    },
    () => new Date(now),
  );
  return { source, advance: (ms: number) => (now += ms), calls: () => calls };
};

describe("formatUsd", () => {
  test("turns whole cents per whole hbars into a 6 place decimal string", () => {
    expect(formatUsd(152728n, 30000n)).toBe("0.050909");
    expect(formatUsd(30000n, 30000n)).toBe("0.010000");
    expect(formatUsd(3000000n, 30000n)).toBe("1.000000");
  });
});

describe("rateSource", () => {
  test("the live rate is stamped now and fetched at most once per 10 s", async () => {
    const s = setup();
    const a = await s.source.live();
    expect(a).toEqual({ hbarUsd: "0.050909", asOf: boot.toISOString() });
    s.advance(5_000);
    expect((await s.source.live()).asOf).toBe(boot.toISOString());
    expect(s.calls()).toBe(1);
    s.advance(6_000);
    expect((await s.source.live()).asOf).toBe(new Date(boot.getTime() + 11_000).toISOString());
    expect(s.calls()).toBe(2);
  });

  test("the cached route keeps the boot snapshot, so its asOf only gets older", async () => {
    const s = setup();
    await s.source.boot();
    s.advance(600_000);
    expect(await s.source.cached()).toEqual({ hbarUsd: "0.050909", asOf: boot.toISOString() });
  });
});
