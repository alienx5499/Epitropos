import { describe, expect, test } from "bun:test";
import { tinybar } from "@epitropos/shared-kernel";
import type { AgentDecision } from "../../src/domain/decision.ts";
import { type Escrow, newEscrow } from "../../src/domain/escrow.ts";
import { capFor, guardDecision, needsApproval, RELEASE_POLICY } from "../../src/domain/policy.ts";
import { buyer, pid, t0 } from "../support/escrows.ts";

const decision = (verdict: "trust" | "cancel"): AgentDecision => ({
  verdict,
  reason: "r",
  model: "m",
  inputHash: "0x00",
  rate: { usdPerHbar: 0.05, source: "s", at: t0.toISOString() },
  costMicroUsd: 0,
});

const open = (patch: Partial<Escrow> = {}): Escrow => ({
  ...newEscrow({ paymentId: pid(1), payer: buyer, amount: tinybar(500_000_000n) }, "s.eth", t0),
  state: "passed",
  scheduleId: "0.0.5001",
  expiresAt: new Date(t0.getTime() + 180_000),
  ...patch,
});

const now = new Date(t0.getTime() + 10_000);
const nearExpiry = new Date(t0.getTime() + 170_000);

describe("guardDecision", () => {
  test("allows a cancel while the escrow is open with time left", () => {
    expect(guardDecision(open(), decision("cancel"), now)).toEqual({ ok: true });
  });

  test("rejects any decision on an escrow that already settled", () => {
    for (const state of ["paid_out", "refunded_late", "cancelled_by_agent", "failed"] as const) {
      expect(guardDecision(open({ state }), decision("cancel"), now).ok).toBe(false);
      expect(guardDecision(open({ state }), decision("trust"), now).ok).toBe(false);
    }
  });

  test("rejects a cancel too close to expiry or without a schedule", () => {
    expect(guardDecision(open(), decision("cancel"), nearExpiry).ok).toBe(false);
    expect(guardDecision(open({ scheduleId: null }), decision("cancel"), now).ok).toBe(false);
  });

  test("a trust is still fine near expiry while the escrow is open", () => {
    expect(guardDecision(open(), decision("trust"), nearExpiry).ok).toBe(true);
  });
});

describe("needsApproval", () => {
  test("a price at the threshold is paid, one above waits for a person", () => {
    const at = RELEASE_POLICY.approvalThreshold;
    expect(needsApproval(RELEASE_POLICY, at)).toBe(false);
    expect(needsApproval(RELEASE_POLICY, tinybar(at.minor + 1n))).toBe(true);
  });

  test("an amount in another asset has no known value and is held", () => {
    const usdc = { minor: 1n, asset: { hts: "0.0.429274", decimals: 6 } } as const;
    expect(needsApproval(RELEASE_POLICY, usdc)).toBe(true);
  });
});

describe("capFor", () => {
  test("our own sellers have no cap, any other seller has the policy's", () => {
    const policy = { ...RELEASE_POLICY, uncappedSellers: new Set(["weather.epitropos.eth"]) };
    expect(capFor(policy, "Weather.Epitropos.eth")).toBeNull();
    expect(capFor(policy, "someone.eth")).toEqual(RELEASE_POLICY.sellerCap);
    expect(capFor(RELEASE_POLICY, "weather.epitropos.eth")).toEqual(RELEASE_POLICY.sellerCap);
  });
});
