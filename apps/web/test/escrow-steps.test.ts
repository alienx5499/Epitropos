import { describe, expect, test } from "bun:test";
import type { EscrowView } from "@epitropos/escrow";
import { escrowSteps, outcome, refundDue } from "../src/lib/escrow-steps.ts";
import { localTime } from "../src/lib/local-time.ts";

const base: EscrowView = {
  paymentId: "0.0.5@1796210730.1",
  state: "clock_running",
  final: false,
  buyer: "0.0.5",
  seller: "weather.epitropos.eth",
  price: "500000000",
  asset: "HBAR",
  scheduleId: "0.0.900",
  expiresAt: "2026-12-06T10:03:00.000Z",
  verdict: null,
  decision: null,
  txs: { payment: "0.0.5@1796210730.1" },
  logPending: false,
  receipt: null,
  createdAt: "2026-12-06T10:00:00.000Z",
};

const view = (patch: Partial<EscrowView>): EscrowView => ({ ...base, ...patch });

describe("escrow steps", () => {
  test("while checking, the outcome step waits and the price shows in HBAR", () => {
    const steps = escrowSteps(base);
    expect(steps.map((s) => s.status)).toEqual(["done", "done", "active", "pending"]);
    expect(steps[0]?.detail).toBe("5 HBAR");
    expect(steps[1]?.detail).toMatch(
      /^Refund scheduled for \d\d:\d\d:\d\d \(UTC([+-]\d\d:\d\d)?\)$/,
    );
    expect(outcome(base)).toEqual({ label: "Checking", tone: "wait" });
  });

  test("a pass ends with the schedule deleted and the seller paid", () => {
    const e = view({
      state: "paid_out",
      final: true,
      verdict: { kind: "pass" },
      txs: { payment: "0.0.5@1.1", cancel: "0.0.2@1.2", payout: "0.0.2@1.3" },
    });
    expect(escrowSteps(e).map((s) => [s.key, s.status])).toEqual([
      ["paid", "done"],
      ["clock", "done"],
      ["check", "done"],
      ["cancel", "done"],
      ["payout", "done"],
    ]);
    expect(outcome(e).tone).toBe("ok");
  });

  test("a fail waits for the clock, then shows the refund nobody sent", () => {
    const failed = view({ state: "failed", verdict: { kind: "fail", reasons: ["stale"] } });
    const waiting = escrowSteps(failed);
    expect(waiting[2]).toMatchObject({ status: "fail", detail: "Failed: stale" });
    expect(waiting[3]).toMatchObject({ key: "refund", status: "active" });
    expect(outcome(failed)).toEqual({ label: "Refund scheduled", tone: "refund" });

    const done = view({ ...failed, state: "refunded", txs: { refund: "1796210910.000000001" } });
    expect(escrowSteps(done)[3]).toMatchObject({
      status: "refund",
      title: "Refund fired by itself",
    });
    expect(outcome(done)).toEqual({ label: "Refunded", tone: "refund" });
  });

  describe("bitcoin signet receipt", () => {
    const refunded = view({
      state: "refunded",
      final: true,
      verdict: { kind: "fail", reasons: ["stale"] },
      txs: { refund: "1796210910.000000001" },
    });
    const contract = "0x1111111111111111111111111111111111111111";
    const hash = `0x${"ab".repeat(32)}`;

    test("a written receipt links to its signet tx", () => {
      const steps = escrowSteps({
        ...refunded,
        receipt: { status: "written", tx: hash, contract },
      });
      expect(steps.at(-1)).toEqual({
        key: "receipt",
        title: "Receipt on Bitcoin Signet",
        status: "done",
        link: {
          href: `https://signet.tachibtcscan.com/tx/${hash}`,
          id: hash,
          what: "Receipt transaction",
          site: "Tachi explorer",
        },
        verify: { href: "/api/receipt/0.0.5%401796210730.1" },
      });
    });

    test("a receipt already on chain links to the contract instead", () => {
      const steps = escrowSteps({
        ...refunded,
        receipt: { status: "written", tx: null, contract },
      });
      expect(steps.at(-1)?.link).toEqual({
        href: `https://signet.tachibtcscan.com/evm/contract/${contract}`,
        id: contract,
        what: "Receipt contract",
        site: "Tachi explorer",
      });
    });

    test("a final escrow still owed a receipt shows it pending", () => {
      const steps = escrowSteps({ ...refunded, receipt: { status: "pending" } });
      expect(steps.at(-1)).toMatchObject({ key: "receipt", title: "Receipt pending" });
      expect(steps.at(-1)?.link).toBeUndefined();
    });

    test("with receipts off there is no receipt step", () => {
      expect(escrowSteps(refunded).map((s) => s.key)).not.toContain("receipt");
    });

    test("hashscan links name their site", () => {
      expect(escrowSteps(refunded)[3]?.link?.site).toBe("HashScan");
    });
  });
});

describe("judged escrows", () => {
  const passed = { kind: "pass" } as const;
  const said = {
    verdict: "cancel",
    reason: "Rate is 40% off the reference.",
    model: "llama-3.3",
  } as const;

  test("held for review says the scheduled refund still applies", () => {
    const e = view({ state: "awaiting_approval", verdict: passed });
    expect(escrowSteps(e).at(-1)).toMatchObject({ key: "review", title: "Held for review" });
    expect(escrowSteps(e).at(-1)?.detail).toContain("scheduled refund still returns the money");
    expect(outcome(e).label).toBe("Held for review");
    expect(refundDue(e)).toBe(true);
  });

  test("an agent cancel shows the reason, the model and the refund link", () => {
    const e = view({
      state: "cancelled_by_agent",
      final: true,
      verdict: passed,
      decision: said,
      txs: { payment: "0.0.5@1.1", refund: "0.0.2@1.9" },
    });
    const last = escrowSteps(e).at(-1);
    expect(last).toMatchObject({ status: "refund", title: "AI judge cancelled the payment" });
    expect(last?.detail).toBe("Rate is 40% off the reference. Judged by llama-3.3.");
    expect(last?.link?.href).toContain("0.0.2");
    expect(outcome(e)).toEqual({ label: "Cancelled by AI judge", tone: "refund" });
    expect(refundDue(e)).toBe(false);
  });

  test("while the judge is refunding, the step is in progress", () => {
    const e = view({ state: "agent_cancelling", verdict: passed, decision: said });
    expect(escrowSteps(e).at(-1)?.status).toBe("active");
    expect(outcome(e).label).toBe("Cancelling");
  });

  test("a written receipt carries a verify link", () => {
    const e = view({
      state: "paid_out",
      final: true,
      verdict: passed,
      receipt: { status: "written", tx: "abc", contract: "0xdef" },
    });
    expect(escrowSteps(e).at(-1)?.verify?.href).toBe("/api/receipt/0.0.5%401796210730.1");
  });
});

describe("localTime", () => {
  test("shows the clock in the given zone with its UTC offset", () => {
    expect(localTime("2026-12-04T07:58:11.000Z", { timeZone: "Asia/Kolkata" })).toBe(
      "13:28:11 (UTC+05:30)",
    );
    expect(localTime("2026-12-04T07:58:11.000Z", { timeZone: "UTC" })).toBe("07:58:11 (UTC)");
    expect(localTime("2026-12-04T07:58:11.000Z", { timeZone: "America/New_York" })).toBe(
      "02:58:11 (UTC-05:00)",
    );
    // The ledger strip: date, no seconds, still with the offset.
    expect(
      localTime("2026-12-04T20:58:11.000Z", {
        timeZone: "Asia/Kolkata",
        date: true,
        seconds: false,
      }),
    ).toBe("12-05 02:28 (UTC+05:30)");
  });
});
