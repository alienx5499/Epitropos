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
  test("bounds a huge answer, and the hash covers what the judge sees", () => {
    const big = judgeInputOf(promise(), { blob: "x".repeat(10_000) }, rate);
    expect(JSON.stringify(big.answer).length).toBeLessThan(4100);
    const again = judgeInputOf(promise(), { blob: "x".repeat(10_000) }, rate);
    expect(inputHashOf(big)).toBe(inputHashOf(again));
  });

  test("keeps a small answer as it is", () => {
    expect(judgeInputOf(promise(), { hbarUsd: "0.05" }, rate).answer).toEqual({ hbarUsd: "0.05" });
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
