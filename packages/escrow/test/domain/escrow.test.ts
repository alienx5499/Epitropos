import { describe, expect, test } from "bun:test";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import {
  amend,
  canCancel,
  type Escrow,
  type EscrowState,
  IllegalTransition,
  newEscrow,
  transition,
} from "../../src/domain/escrow.ts";

const now = new Date("2026-12-05T09:00:00Z");
const settled = {
  paymentId: parsePaymentId("0.0.123@1796210730.357446106"),
  payer: parseAccountId("0.0.9001"),
  amount: tinybar(500_000_000n),
};

const fresh = (): Escrow => newEscrow(settled, "rates.epitropos.eth", now);
const inState = (state: EscrowState, patch: Partial<Escrow> = {}): Escrow => ({
  ...fresh(),
  state,
  ...patch,
});

describe("newEscrow", () => {
  test("starts opened at version 0 with nothing scheduled", () => {
    const e = fresh();
    expect(e.state).toBe("opened");
    expect(e.version).toBe(0);
    expect(e.scheduleId).toBe(null);
    expect(e.expiresAt).toBe(null);
    expect(e.verdict).toBe(null);
    expect(e.logPending).toBe(false);
    expect(e.buyer).toBe(settled.payer);
    expect(e.price).toEqual(settled.amount);
    expect(e.seller).toBe("rates.epitropos.eth");
  });
});

describe("transition", () => {
  const allowed: [EscrowState, EscrowState][] = [
    ["opened", "clock_running"],
    ["opened", "refunded_direct"],
    ["clock_running", "passed"],
    ["clock_running", "failed"],
    ["clock_running", "refunded_late"],
    ["passed", "cancelling"],
    ["passed", "refunded_late"],
    ["passed", "awaiting_approval"],
    ["passed", "agent_cancelling"],
    ["awaiting_approval", "refunded_late"],
    ["agent_cancelling", "cancelled_by_agent"],
    ["agent_cancelling", "refunded_late"],
    ["cancelling", "paid_out"],
    ["cancelling", "refunded_late"],
    ["failed", "refunded"],
  ];
  for (const [from, to] of allowed) {
    test(`${from} to ${to} works and bumps the version`, () => {
      const out = transition(inState(from, { version: 4 }), to);
      expect(out.state).toBe(to);
      expect(out.version).toBe(5);
    });
  }

  test("failed to paid_out throws IllegalTransition", () => {
    expect(() => transition(inState("failed"), "paid_out")).toThrow(IllegalTransition);
  });

  test("every pair outside the allowed list throws", () => {
    const states: EscrowState[] = [
      "opened",
      "clock_running",
      "passed",
      "cancelling",
      "paid_out",
      "failed",
      "refunded",
      "refunded_late",
      "refunded_direct",
      "awaiting_approval",
      "agent_cancelling",
      "cancelled_by_agent",
    ];
    const ok = new Set(allowed.map(([a, b]) => `${a}>${b}`));
    for (const from of states) {
      for (const to of states) {
        if (ok.has(`${from}>${to}`)) continue;
        expect(() => transition(inState(from), to)).toThrow(IllegalTransition);
      }
    }
  });

  test("applies the patch and leaves the input untouched", () => {
    const before = fresh();
    const out = transition(before, "clock_running", { scheduleId: "0.0.555" });
    expect(out.scheduleId).toBe("0.0.555");
    expect(before.scheduleId).toBe(null);
    expect(before.state).toBe("opened");
  });
});

describe("canCancel", () => {
  const expiresAt = new Date("2026-12-05T09:03:00Z");
  const passed = inState("passed", { expiresAt });
  const secBefore = (s: number) => new Date(expiresAt.getTime() - s * 1000);

  test("true 21 s before expiry", () => {
    expect(canCancel(passed, secBefore(21))).toBe(true);
  });
  test("true with exactly 20 s left", () => {
    expect(canCancel(passed, secBefore(20))).toBe(true);
  });
  test("false 19 s before expiry", () => {
    expect(canCancel(passed, secBefore(19))).toBe(false);
  });
  test("false after expiry", () => {
    expect(canCancel(passed, secBefore(-5))).toBe(false);
  });
  test("false when the state is not passed", () => {
    expect(canCancel(inState("failed", { expiresAt }), secBefore(60))).toBe(false);
  });
  test("false when no clock was started", () => {
    expect(canCancel(inState("passed"), now)).toBe(false);
  });
  test("a larger guard is honoured", () => {
    expect(canCancel(passed, secBefore(25), 30)).toBe(false);
  });
});

describe("amend", () => {
  test("changes bookkeeping fields and bumps the version, keeping the state", () => {
    const e = inState("refunded");
    const next = amend(e, { costed: true, logPending: true });
    expect(next.state).toBe("refunded");
    expect(next.costed).toBe(true);
    expect(next.logPending).toBe(true);
    expect(next.version).toBe(e.version + 1);
  });

  test("a new escrow is not costed yet", () => {
    expect(fresh().costed).toBe(false);
  });
});
