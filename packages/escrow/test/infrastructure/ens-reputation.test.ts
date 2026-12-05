import { describe, expect, test } from "bun:test";
import { FixedClock, must } from "@epitropos/testing";
import type { ReputationSource } from "../../src/application/reputation-writer.ts";
import {
  applyVerdict,
  emptyReputation,
  encodeReputation,
  REPUTATION_KEY,
  type SellerReputation,
} from "../../src/domain/reputation.ts";
import { EnsResolver } from "../../src/infrastructure/ens/ens-resolver.ts";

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

describe("EnsResolver reputation", () => {
  const AT = new Date("2026-12-05T08:59:00Z");
  const withReputation = (text: string | null, source: ReputationSource | null = null) => {
    const clock = new FixedClock(new Date("2026-12-05T09:00:00Z"));
    const read = async (_n: string, key: string) =>
      key === REPUTATION_KEY ? text : (records[key] ?? null);
    return new EnsResolver(read, clock, {}, source);
  };
  const storeWith = (rep: SellerReputation | null): ReputationSource => ({
    reputations: async (names) =>
      new Map(rep ? names.map((n) => [n, { rep, version: 1 }] as const) : []),
  });
  const failingStore: ReputationSource = {
    reputations: async () => {
      throw new Error("db down https://user:pw@db.example/x");
    },
  };
  const failing = (["fail", "fail", "fail"] as const).reduce(
    (r, v) => applyVerdict(r, v, AT),
    emptyReputation(),
  );
  const good = applyVerdict(emptyReputation(), "pass", AT);
  const quoted = async (r: EnsResolver) => (await r.lookup([NAME])).get(NAME);
  const pruned = encodeReputation(
    (["fail", "fail", "fail"] as const).reduce((r, v) => applyVerdict(r, v, AT), emptyReputation()),
  );
  const NAME = "rates.epitropos.eth";

  test("with an allowlist, only allowlisted names fall back to the ENS record", async () => {
    const read = async (_n: string, key: string) =>
      key === REPUTATION_KEY ? pruned : (records[key] ?? null);
    const clock = new FixedClock(new Date("2026-12-05T09:00:00Z"));
    const only = (names: string[]) =>
      new EnsResolver(read, clock, {}, storeWith(null), new Set(names));
    expect((await quoted(only([NAME])))?.ok).toBe(false);
    expect((await quoted(only(["other.epitropos.eth"])))?.ok).toBe(true);
    const garbled = new EnsResolver(
      async (_n, key) => (key === REPUTATION_KEY ? "{not json" : (records[key] ?? null)),
      clock,
      {},
      storeWith(null),
      new Set([NAME]),
    );
    expect((await quoted(garbled))?.ok).toBe(false);
  });

  test("refuses to quote a pruned seller with a fixed reason", async () => {
    const out = (await withReputation(pruned).lookup([NAME])).get(NAME);
    expect(out).toEqual({
      ok: false,
      reason: "pruned",
      detail: "seller pruned after repeated failures",
    });
  });

  test("a kept demo seller is still quoted when pruned, others stay refused", async () => {
    const read = async (_n: string, key: string) =>
      key === REPUTATION_KEY ? pruned : (records[key] ?? null);
    const clock = new FixedClock(new Date("2026-12-05T09:00:00Z"));
    const kept = new EnsResolver(read, clock, {}, storeWith(null), null, new Set([NAME]));
    expect((await quoted(kept))?.ok).toBe(true);
    const notKept = new EnsResolver(read, clock, {}, storeWith(null), null, new Set(["x.eth"]));
    expect((await quoted(notKept))?.ok).toBe(false);
  });

  test("quotes an active seller and exposes its reputation for display", async () => {
    const active = encodeReputation(applyVerdict(emptyReputation(), "pass", AT));
    const resolver = withReputation(active);
    expect(must((await resolver.lookup([NAME])).get(NAME)).ok).toBe(true);
    const shown = await resolver.display(NAME);
    expect(shown.reputation).toMatchObject({ passes: 1, status: "active" });
  });

  test("no record at all does not block the seller", async () => {
    expect(must(await quoted(withReputation(null))).ok).toBe(true);
  });

  test("a record that is present but unreadable fails closed", async () => {
    for (const text of [
      "garbage",
      '{"v":1,"p":1,"f":0,"c":0,"l":"p","t":4102444800,"r":"p","s":"a"}',
      '{"v":1,"p":2,"f":0,"c":0,"r":"","s":"a"}',
    ]) {
      expect(await quoted(withReputation(text))).toMatchObject({ ok: false, reason: "pruned" });
    }
  });

  test("a status of active over a failing history is refused", async () => {
    const lying = encodeReputation({ ...failing, status: "active" });
    expect(await quoted(withReputation(lying))).toMatchObject({ ok: false, reason: "pruned" });
  });

  test("the store wins over the ENS mirror in both directions", async () => {
    expect(await quoted(withReputation(pruned, storeWith(good)))).toMatchObject({ ok: true });
    const mirrorSaysFine = encodeReputation(good);
    expect(await quoted(withReputation(mirrorSaysFine, storeWith(failing)))).toMatchObject({
      ok: false,
      reason: "pruned",
    });
  });

  test("the ENS mirror is only a fallback when the store has no entry", async () => {
    expect(await quoted(withReputation(pruned, storeWith(null)))).toMatchObject({
      reason: "pruned",
    });
    expect(await quoted(withReputation("garbage", storeWith(null)))).toMatchObject({
      reason: "pruned",
    });
    expect(await quoted(withReputation(null, storeWith(null)))).toMatchObject({ ok: true });
  });

  test("an unreadable store refuses every seller and leaks nothing", async () => {
    const out = await quoted(withReputation(null, failingStore));
    expect(out).toEqual({
      ok: false,
      reason: "missing_record",
      detail: "reputation store unavailable",
    });
  });

  test("the store is asked once for all names, alongside the ENS reads", async () => {
    let calls = 0;
    const source: ReputationSource = {
      reputations: async () => {
        calls++;
        return new Map();
      },
    };
    const clock = new FixedClock(new Date("2026-12-05T09:00:00Z"));
    const resolver = new EnsResolver(async () => null, clock, {}, source);
    await resolver.lookup(["a.epitropos.eth", "b.epitropos.eth", "c.epitropos.eth"]);
    expect(calls).toBe(1);
  });

  test("display still shows a pruned seller's reputation", async () => {
    const shown = await withReputation(pruned).display(NAME);
    expect(shown.reputation?.status).toBe("pruned");
  });
});
