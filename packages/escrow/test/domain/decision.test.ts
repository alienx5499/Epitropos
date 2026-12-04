import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  type AgentDecision,
  canonicalJson,
  clampReason,
  decisionHash,
  inputHashOf,
  judgeInputOf,
  MAX_REASON,
  microUsdToTinybars,
  missingPromised,
  unavailableDecision,
} from "../../src/domain/decision.ts";
import { promise } from "../support/promise.ts";

const rate = { usdPerHbar: 0.05, source: "coingecko", at: "2026-12-07T01:00:00.000Z" };
const decision: AgentDecision = {
  verdict: "cancel",
  reason: "rate is far from the reference",
  model: "m",
  inputHash: "0xab",
  rate,
  costMicroUsd: 12,
};

describe("canonicalJson", () => {
  test("sorts keys at every depth and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [{ y: 1, x: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[{"x":2,"y":1}]},"b":1}',
    );
  });
});

describe("decisionHash", () => {
  test("is the 0x sha256 of the sorted-key JSON", () => {
    const text = canonicalJson(decision);
    expect(decisionHash(decision)).toBe(`0x${createHash("sha256").update(text).digest("hex")}`);
  });

  test("does not depend on key order and changes with any field", () => {
    const shuffled = {
      costMicroUsd: 12,
      rate,
      model: "m",
      inputHash: "0xab",
      reason: decision.reason,
      verdict: "cancel",
    } as AgentDecision;
    expect(decisionHash(shuffled)).toBe(decisionHash(decision));
    expect(decisionHash({ ...decision, costMicroUsd: 13 })).not.toBe(decisionHash(decision));
  });
});

describe("judgeInputOf", () => {
  const answerView = (i: ReturnType<typeof judgeInputOf>) =>
    i.answer as { promised: Record<string, unknown>; other: Record<string, unknown> };

  test("padding cannot push the promised fields out of the judge's view", () => {
    const padded = { aaa: "x".repeat(50_000), hbarUsd: "0.0750", asOf: "2026-12-07T01:00:00Z" };
    const input = judgeInputOf(promise(), padded, rate);
    expect(answerView(input).promised).toEqual({
      hbarUsd: "0.0750",
      asOf: "2026-12-07T01:00:00Z",
    });
    expect(JSON.stringify(input).length).toBeLessThan(2000);
  });

  test("a huge promised value is bounded, and many extra keys give a small sample", () => {
    const body: Record<string, unknown> = { hbarUsd: "9".repeat(5000), asOf: "t" };
    for (let i = 0; i < 100; i++) body[`k${i}`] = "y".repeat(1000);
    const input = judgeInputOf(promise(), body, rate);
    expect(JSON.stringify(answerView(input).promised.hbarUsd).length).toBeLessThan(300);
    expect(Object.keys(answerView(input).other)).toHaveLength(10);
    expect(JSON.stringify(input).length).toBeLessThan(4000);
  });

  test("the hash is the same for the same answer", () => {
    const a = judgeInputOf(promise(), { hbarUsd: "1", asOf: "t" }, rate);
    expect(inputHashOf(a)).toBe(
      inputHashOf(judgeInputOf(promise(), { asOf: "t", hbarUsd: "1" }, rate)),
    );
  });
});

describe("missingPromised", () => {
  test("lists promised fields that are absent or null, by name", () => {
    expect(missingPromised(promise(), { hbarUsd: null, junk: 1 })).toEqual(["hbarUsd", "asOf"]);
    expect(missingPromised(promise(), { hbarUsd: "1", asOf: "t" })).toEqual([]);
    expect(missingPromised(promise(), "not an object")).toEqual(["hbarUsd", "asOf"]);
  });
});

describe("helpers", () => {
  test("clampReason keeps at most 200 characters", () => {
    expect(clampReason("a".repeat(500))).toHaveLength(MAX_REASON);
  });

  test("an unavailable judge trusts, costs nothing and says so", () => {
    const d = unavailableDecision(new Date("2026-12-07T01:00:00Z"), "m", null);
    expect(d).toMatchObject({ verdict: "trust", reason: "judge unavailable", costMicroUsd: 0 });
  });

  test("micro dollars become tinybars rounded up, and nothing at a zero rate", () => {
    // 1 cent of cost at 5 cents per HBAR is 0.2 HBAR.
    expect(microUsdToTinybars(10_000, 0.05)).toBe(20_000_000n);
    expect(microUsdToTinybars(1, 0.05)).toBe(2_000n);
    expect(microUsdToTinybars(5, 0)).toBe(0n);
    expect(microUsdToTinybars(0, 0.05)).toBe(0n);
  });
});
