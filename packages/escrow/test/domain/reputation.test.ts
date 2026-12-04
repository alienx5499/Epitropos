import { describe, expect, test } from "bun:test";
import {
  applyVerdict,
  decodeReputation,
  emptyReputation,
  encodeReputation,
  MAX_RECORD_BYTES,
  type ReputationVerdict,
  type SellerReputation,
  withEffectiveStatus,
} from "../../src/domain/reputation.ts";

const T = new Date("2026-12-07T09:00:00Z");
const NOW = new Date("2026-12-07T09:01:00Z");

const run = (verdicts: ReputationVerdict[], from: SellerReputation = emptyReputation()) =>
  verdicts.reduce((rep, v) => applyVerdict(rep, v, T), from);

describe("applyVerdict", () => {
  test("counts each verdict and remembers the last one", () => {
    const rep = run(["pass", "pass", "fail", "cancelled_by_agent"]);
    expect(rep).toMatchObject({
      passes: 2,
      fails: 1,
      cancels: 1,
      lastVerdict: "cancelled_by_agent",
    });
    expect(rep.lastAt).toEqual(T);
    expect(rep.status).toBe("active");
  });

  test("does not change its input", () => {
    const before = emptyReputation();
    applyVerdict(before, "fail", T);
    expect(before).toEqual(emptyReputation());
  });

  test("prunes at 3 fails or cancels among the last 5", () => {
    expect(run(["fail", "fail"]).status).toBe("active");
    expect(run(["fail", "cancelled_by_agent", "fail"]).status).toBe("pruned");
    expect(run(["fail", "fail", "pass", "pass", "fail"]).status).toBe("pruned");
  });

  test("failures older than the window no longer count", () => {
    const rep = run(["fail", "fail", "pass", "pass", "pass", "pass", "fail"]);
    expect(rep.recent).toEqual(["pass", "pass", "pass", "pass", "fail"]);
    expect(rep.status).toBe("active");
  });

  test("the rule is configurable and validated", () => {
    expect(applyVerdict(emptyReputation(), "fail", T, { window: 2, maxBad: 1 }).status).toBe(
      "pruned",
    );
    expect(() => applyVerdict(emptyReputation(), "fail", T, { window: 2, maxBad: 3 })).toThrow(
      RangeError,
    );
  });

  test("a pruned seller stays pruned through later passes", () => {
    const pruned = run(["fail", "fail", "fail"]);
    expect(run(["pass", "pass", "pass", "pass", "pass", "pass"], pruned).status).toBe("pruned");
  });
});

describe("record encoding", () => {
  test("round trips", () => {
    const rep = run(["pass", "fail", "cancelled_by_agent", "pass"]);
    expect(decodeReputation(encodeReputation(rep), NOW)).toEqual(rep);
    expect(decodeReputation(encodeReputation(emptyReputation()), NOW)).toEqual(emptyReputation());
  });

  test("is compact and canonical", () => {
    const text = encodeReputation(run(["pass", "fail"]));
    expect(text).toBe('{"v":1,"p":1,"f":1,"c":0,"l":"f","t":1796634000,"r":"pf","s":"a"}');
  });

  test("stays within 256 bytes in the worst case", () => {
    const rule = { window: 64, maxBad: 64 };
    let rep = emptyReputation();
    rep = { ...rep, passes: 999_999_999, fails: 999_999_999, cancels: 999_999_999 };
    for (let i = 0; i < 70; i++) rep = applyVerdict(rep, "cancelled_by_agent", T, rule);
    const bytes = new TextEncoder().encode(encodeReputation(rep)).length;
    expect(bytes).toBeLessThanOrEqual(MAX_RECORD_BYTES);
    expect(rep.cancels).toBe(1_000_000_000);
  });

  test("rejects anything it did not write", () => {
    for (const bad of [
      "",
      "not json",
      "[]",
      '{"v":2,"p":0,"f":0,"c":0,"r":"","s":"a"}',
      '{"v":1,"p":-1,"f":0,"c":0,"r":"","s":"a"}',
      '{"v":1,"p":0,"f":0,"c":0,"r":"x","s":"a"}',
      '{"v":1,"p":0,"f":0,"c":0,"r":"","s":"z"}',
      '{"v":1,"p":0,"f":0,"c":0,"l":"p","r":"","s":"a"}',
      `{"v":1,"p":0,"f":0,"c":0,"r":"","s":"a","x":"${"a".repeat(300)}"}`,
    ]) {
      expect(decodeReputation(bad, NOW)).toBeNull();
    }
  });
});

describe("a record that cannot be trusted", () => {
  const rec = (o: Record<string, unknown>) =>
    JSON.stringify({ v: 1, p: 1, f: 0, c: 0, l: "p", t: 1796634000, r: "p", s: "a", ...o });

  test("a time in the future beyond a small skew, or before the project, is refused", () => {
    expect(decodeReputation(rec({ t: Math.floor(NOW.getTime() / 1000) + 600 }), NOW)).toBeNull();
    expect(decodeReputation(rec({ t: Math.floor(NOW.getTime() / 1000) + 60 }), NOW)).not.toBeNull();
    expect(decodeReputation(rec({ t: 1_000_000_000 }), NOW)).toBeNull();
  });

  test("counts above the cap are refused", () => {
    expect(decodeReputation(rec({ p: 1_000_000_001 }), NOW)).toBeNull();
  });

  test("counts, window and last verdict must agree", () => {
    expect(decodeReputation(rec({ r: "pp" }), NOW)).toBeNull();
    expect(decodeReputation(rec({ r: "f" }), NOW)).toBeNull();
    expect(decodeReputation(rec({ l: "f", r: "p" }), NOW)).toBeNull();
    expect(decodeReputation(rec({ p: 0, f: 0, c: 0, r: "" }), NOW)).toBeNull();
  });

  test("a status of active over a failing history is read as pruned", () => {
    const rep = decodeReputation(rec({ p: 0, f: 3, c: 0, l: "f", r: "fff", s: "a" }), NOW);
    expect(rep?.status).toBe("pruned");
  });

  test("withEffectiveStatus recomputes from the window and keeps a prune", () => {
    const failing = { ...emptyReputation(), recent: ["fail", "fail", "fail"] as const };
    expect(withEffectiveStatus({ ...failing, recent: [...failing.recent] }).status).toBe("pruned");
    expect(withEffectiveStatus({ ...emptyReputation(), status: "pruned" }).status).toBe("pruned");
    expect(withEffectiveStatus(emptyReputation()).status).toBe("active");
  });
});
