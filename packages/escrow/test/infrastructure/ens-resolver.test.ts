import { describe, expect, test } from "bun:test";
import { FixedClock, must } from "@epitropos/testing";
import {
  applyVerdict,
  emptyReputation,
  encodeReputation,
  REPUTATION_KEY,
} from "../../src/domain/reputation.ts";
import {
  EnsResolver,
  PROMISE_KEYS,
  viemTextReader,
} from "../../src/infrastructure/ens/ens-resolver.ts";

const PROMISE = JSON.stringify({
  v: 1,
  payTo: "0.0.7001",
  asset: "0.0.0",
  price: "500000000",
  fields: ["hbarUsd", "asOf"],
  freshField: "asOf",
  maxAgeSec: 60,
  maxLatencyMs: 2000,
  refundAfterSec: 180,
});

const records: Record<string, string> = {
  "agent-context": "HBAR/USD rate",
  "agent-endpoint[web]": "https://rates.example/rate",
  "eth.epitropos.promise": PROMISE,
};

const setup = (delayMs = 0, failFirst = false) => {
  let fail = failFirst;
  const reads: string[] = [];
  const clock = new FixedClock(new Date("2026-12-05T09:00:00Z"));
  const read = async (name: string, key: string) => {
    reads.push(`${name}|${key}`);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    if (fail) throw new Error("HTTP request failed. URL: https://rpc.example/v2/SECRETKEY");
    return name.endsWith("epitropos.eth") ? (records[key] ?? null) : null;
  };
  const failReads = (on: boolean) => {
    fail = on;
  };
  return { reads, clock, failReads, resolver: new EnsResolver(read, clock) };
};

describe("EnsResolver", () => {
  test("an RPC failure never puts the provider URL or key into the answer", async () => {
    const { resolver } = setup(0, true);
    const out = must((await resolver.lookup(["rates.epitropos.eth"])).get("rates.epitropos.eth"));
    expect(out).toEqual({ ok: false, reason: "missing_record", detail: "ens read failed" });
    expect(JSON.stringify(out)).not.toContain("SECRETKEY");
  });

  test("reads the three promise records and parses them", async () => {
    const { resolver, reads } = setup();
    const out = must((await resolver.lookup(["rates.epitropos.eth"])).get("rates.epitropos.eth"));
    expect(out.ok).toBe(true);
    expect(reads.map((r) => r.split("|")[1]).sort()).toEqual(
      [...PROMISE_KEYS, REPUTATION_KEY].sort(),
    );
  });

  test("a second lookup inside 60 s reads nothing, after 61 s reads again", async () => {
    const { resolver, reads, clock } = setup();
    await resolver.lookup(["rates.epitropos.eth"]);
    await resolver.lookup(["rates.epitropos.eth"]);
    expect(reads).toHaveLength(4);
    clock.advance(61_000);
    await resolver.lookup(["rates.epitropos.eth"]);
    expect(reads).toHaveLength(8);
  });

  test("two concurrent lookups share one read", async () => {
    const { resolver, reads } = setup(20);
    await Promise.all([
      resolver.lookup(["rates.epitropos.eth"]),
      resolver.lookup(["rates.epitropos.eth"]),
    ]);
    expect(reads).toHaveLength(4);
  });

  test("two names are read concurrently", async () => {
    const { resolver, reads } = setup(30);
    const t = performance.now();
    const out = await resolver.lookup(["a.epitropos.eth", "b.epitropos.eth"]);
    expect(performance.now() - t).toBeLessThan(55);
    expect(reads).toHaveLength(8);
    expect(out.size).toBe(2);
  });

  test("a read error gives missing_record and is not cached", async () => {
    const { resolver, reads } = setup(0, true);
    const out = must((await resolver.lookup(["rates.epitropos.eth"])).get("rates.epitropos.eth"));
    expect(out).toMatchObject({ ok: false, reason: "missing_record" });
    await resolver.lookup(["rates.epitropos.eth"]);
    expect(reads).toHaveLength(8);
  });

  test("a fresh read says when it happened; a cache hit keeps that time", async () => {
    const { resolver, clock } = setup();
    const first = await resolver.display("rates.epitropos.eth");
    expect(first.readAt).toEqual(new Date("2026-12-05T09:00:00Z"));
    clock.advance(30_000);
    const hit = await resolver.display("rates.epitropos.eth");
    expect(hit.readAt).toEqual(new Date("2026-12-05T09:00:00Z"));
    expect(hit.stale).toBe(false);
  });

  test("display serves the last good read, marked stale, for up to 5 minutes of RPC failure", async () => {
    const { resolver, clock, failReads } = setup();
    await resolver.lookup(["rates.epitropos.eth"]);
    clock.advance(4 * 60_000);
    failReads(true);
    const out = await resolver.display("rates.epitropos.eth");
    expect(out.value.ok).toBe(true);
    expect(out.stale).toBe(true);
    expect(out.readAt).toEqual(new Date("2026-12-05T09:00:00Z"));
  });

  test("past 5 minutes a failed read is a failure, even for display", async () => {
    const { resolver, clock, failReads } = setup();
    await resolver.lookup(["rates.epitropos.eth"]);
    clock.advance(5 * 60_000 + 1);
    failReads(true);
    expect(await resolver.display("rates.epitropos.eth")).toEqual({
      value: { ok: false, reason: "missing_record", detail: "ens read failed" },
      readAt: null,
      reputation: null,
      stale: false,
    });
  });

  test("lookup, used to quote and pay, never returns a stale promise", async () => {
    const { resolver, clock, failReads } = setup();
    await resolver.lookup(["rates.epitropos.eth"]);
    clock.advance(61_000);
    failReads(true);
    const out = must((await resolver.lookup(["rates.epitropos.eth"])).get("rates.epitropos.eth"));
    expect(out).toEqual({ ok: false, reason: "missing_record", detail: "ens read failed" });
  });

  test("names are normalised so case does not split the cache", async () => {
    const { resolver, reads } = setup();
    await resolver.lookup(["Rates.Epitropos.eth"]);
    const out = await resolver.lookup(["rates.epitropos.eth"]);
    expect(reads).toHaveLength(4);
    expect(out.has("rates.epitropos.eth")).toBe(true);
  });

  test("the cache holds at most 256 names, dropping the oldest", async () => {
    const { resolver, reads } = setup();
    for (let i = 0; i < 257; i++) await resolver.lookup([`n${i}.epitropos.eth`]);
    reads.length = 0;
    await resolver.lookup(["n0.epitropos.eth"]);
    await resolver.lookup(["n256.epitropos.eth"]);
    expect(reads).toHaveLength(4);
  });

  test("a localhost endpoint is refused unless the resolver allows local sellers", async () => {
    const read = async (_n: string, key: string) =>
      key === "agent-endpoint[web]" ? "http://localhost:8787/rate" : (records[key] ?? null);
    const clock = new FixedClock(new Date("2026-12-05T09:00:00Z"));
    const strict = await new EnsResolver(read, clock).lookup(["rates.epitropos.eth"]);
    expect(strict.get("rates.epitropos.eth")?.ok).toBe(false);
    const local = await new EnsResolver(read, clock, { allowLocal: true }).lookup([
      "rates.epitropos.eth",
    ]);
    expect(local.get("rates.epitropos.eth")?.ok).toBe(true);
  });
});

describe("EnsResolver reputation", () => {
  const AT = new Date("2026-12-07T09:00:00Z");
  const withReputation = (text: string | null) => {
    const clock = new FixedClock(new Date("2026-12-05T09:00:00Z"));
    const read = async (_n: string, key: string) =>
      key === REPUTATION_KEY ? text : (records[key] ?? null);
    return new EnsResolver(read, clock);
  };
  const pruned = encodeReputation(
    (["fail", "fail", "fail"] as const).reduce((r, v) => applyVerdict(r, v, AT), emptyReputation()),
  );
  const NAME = "rates.epitropos.eth";

  test("refuses to quote a pruned seller with a fixed reason", async () => {
    const out = (await withReputation(pruned).lookup([NAME])).get(NAME);
    expect(out).toEqual({
      ok: false,
      reason: "pruned",
      detail: "seller pruned after repeated failures",
    });
  });

  test("quotes an active seller and exposes its reputation for display", async () => {
    const active = encodeReputation(applyVerdict(emptyReputation(), "pass", AT));
    const resolver = withReputation(active);
    expect(must((await resolver.lookup([NAME])).get(NAME)).ok).toBe(true);
    const shown = await resolver.display(NAME);
    expect(shown.reputation).toMatchObject({ passes: 1, status: "active" });
  });

  test("no record or a malformed one does not block the seller", async () => {
    for (const text of [null, "garbage"]) {
      expect(must((await withReputation(text).lookup([NAME])).get(NAME)).ok).toBe(true);
    }
  });

  test("display still shows a pruned seller's reputation", async () => {
    const shown = await withReputation(pruned).display(NAME);
    expect(shown.reputation?.status).toBe("pruned");
  });
});

describe("viemTextReader", () => {
  test("a failing RPC is asked once per call, not retried", async () => {
    let hits = 0;
    const srv = Bun.serve({
      port: 0,
      fetch: () => {
        hits++;
        return new Response("down", { status: 503 });
      },
    });
    try {
      const read = viemTextReader(`http://127.0.0.1:${srv.port}`);
      await expect(read("rates.epitropos.eth", "agent-context")).rejects.toThrow();
      expect(hits).toBe(1);
    } finally {
      srv.stop(true);
    }
  });
});
