import { describe, expect, test } from "bun:test";
import {
  applyVerdict,
  decodeReputation,
  emptyReputation,
  encodeReputation,
  MAX_RECORD_BYTES,
  type ReputationVerdict,
  type SellerReputation,
} from "../../src/domain/reputation.ts";

const T = new Date("2026-12-07T09:00:00Z");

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
    expect(decodeReputation(encodeReputation(rep))).toEqual(rep);
    expect(decodeReputation(encodeReputation(emptyReputation()))).toEqual(emptyReputation());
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
      expect(decodeReputation(bad)).toBeNull();
    }
  });
});
