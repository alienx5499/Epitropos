import { describe, expect, test } from "bun:test";
import { CoinGeckoRate } from "../../src/infrastructure/rate/coingecko-rate.ts";

const setup = (body: unknown = { "hedera-hashgraph": { usd: 0.0499212 } }, status = 200) => {
  let calls = 0;
  let t = Date.parse("2026-12-07T01:00:00Z");
  const http = (async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 5));
    return Response.json(body, { status });
  }) as unknown as typeof fetch;
  return {
    rate: new CoinGeckoRate(http, () => new Date(t)),
    calls: () => calls,
    advance: (ms: number) => (t += ms),
  };
};

describe("CoinGeckoRate", () => {
  test("reads the hedera-hashgraph usd price and names its source", async () => {
    const { rate } = setup();
    expect(await rate.current()).toEqual({
      usdPerHbar: 0.0499212,
      source: "coingecko",
      at: "2026-12-07T01:00:00.000Z",
    });
  });

  test("caches for 60 seconds, then fetches again", async () => {
    const s = setup();
    await s.rate.current();
    s.advance(59_000);
    await s.rate.current();
    expect(s.calls()).toBe(1);
    s.advance(1_000);
    await s.rate.current();
    expect(s.calls()).toBe(2);
  });

  test("callers that arrive together share one request", async () => {
    const s = setup();
    await Promise.all([s.rate.current(), s.rate.current(), s.rate.current()]);
    expect(s.calls()).toBe(1);
  });

  test("an error status or an unusable body throws and is not cached", async () => {
    await expect(setup({}, 429).rate.current()).rejects.toThrow();
    await expect(setup({ "hedera-hashgraph": { usd: "x" } }).rate.current()).rejects.toThrow();
    const s = setup({ "hedera-hashgraph": { usd: 0 } });
    await expect(s.rate.current()).rejects.toThrow();
    await expect(s.rate.current()).rejects.toThrow();
    expect(s.calls()).toBe(2);
  });
});
