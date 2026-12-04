import { describe, expect, test } from "bun:test";
import { tinybar } from "@epitropos/shared-kernel";
import type { AgentDecision } from "../../src/domain/decision.ts";
import { type Escrow, newEscrow } from "../../src/domain/escrow.ts";
import { guardDecision, holdReason, RELEASE_POLICY } from "../../src/domain/policy.ts";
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

describe("holdReason", () => {
  const paid = tinybar(0n);

  test("a price at the threshold is paid, one above waits for a person", () => {
    const at = RELEASE_POLICY.approvalThreshold;
    expect(holdReason(RELEASE_POLICY, at, paid)).toBe(null);
    expect(holdReason(RELEASE_POLICY, tinybar(at.minor + 1n), paid)).toBe("over_threshold");
  });

  test("a seller that would pass the cap waits for a person", () => {
    const nearCap = tinybar(RELEASE_POLICY.sellerCap.minor - 100_000_000n);
    expect(holdReason(RELEASE_POLICY, tinybar(100_000_000n), nearCap)).toBe(null);
    expect(holdReason(RELEASE_POLICY, tinybar(100_000_001n), nearCap)).toBe("over_seller_cap");
  });

  test("an amount in another asset has no known value and is held", () => {
    const usdc = { minor: 1n, asset: { hts: "0.0.429274", decimals: 6 } } as const;
    expect(holdReason(RELEASE_POLICY, usdc, paid)).toBe("over_threshold");
  });
});
