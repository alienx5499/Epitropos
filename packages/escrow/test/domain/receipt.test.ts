import { describe, expect, test } from "bun:test";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { decisionHash } from "../../src/domain/decision.ts";
import { type Escrow, type EscrowState, newEscrow } from "../../src/domain/escrow.ts";
import { owesReceipt, receiptOf } from "../../src/domain/receipt.ts";

const id = parsePaymentId("0.0.123@1796210730.1");
const base = newEscrow(
  { paymentId: id, payer: parseAccountId("0.0.9001"), amount: tinybar(500_000_000n) },
  "rates.epitropos.eth",
  new Date("2026-12-05T09:00:00Z"),
);
const pass = { kind: "pass" } as const;
const stale = { kind: "fail", reasons: ["stale"] } as const;
const at = (state: EscrowState, patch: Partial<Escrow> = {}): Escrow => ({
  ...base,
  state,
  verdict: pass,
  txs: { log: "0.0.1@4.1", payout: "0.0.1@3.1" },
  ...patch,
});

describe("owesReceipt", () => {
  test("a final escrow with a verdict and a logged check owes one", () => {
    expect(owesReceipt(at("paid_out"))).toBe(true);
  });

  test("an escrow still in flight does not", () => {
    expect(owesReceipt(at("passed"))).toBe(false);
    expect(owesReceipt(at("failed", { verdict: stale }))).toBe(false);
  });

  test("a direct refund has no verdict, so no receipt", () => {
    expect(owesReceipt(at("refunded_direct", { verdict: null, txs: {} }))).toBe(false);
  });

  test("a check whose log entry is still pending does not owe one yet", () => {
    expect(owesReceipt(at("paid_out", { logPending: true, txs: { payout: "0.0.1@3.1" } }))).toBe(
      false,
    );
  });

  test("a late refund whose refund tx is not booked yet waits for it", () => {
    expect(owesReceipt(at("refunded_late", { txs: { log: "0.0.1@4.3" } }))).toBe(false);
  });

  test("once the receipt is written it is no longer owed", () => {
    expect(owesReceipt(at("paid_out", { txs: { log: "0.0.1@4.1", receipt: "0xab" } }))).toBe(false);
  });
});

describe("receiptOf", () => {
  test("a pass that was paid out names the payout", () => {
    expect(receiptOf(at("paid_out"))).toEqual({
      paymentId: id,
      verdict: "pass",
      reasons: [],
      outcome: "paid_out",
      price: tinybar(500_000_000n),
      logTx: "0.0.1@4.1",
      settleTx: "0.0.1@3.1",
    });
  });

  test("a fail that was refunded names the refund and its reasons", () => {
    const e = at("refunded", { verdict: stale, txs: { log: "0.0.1@4.2", refund: "0.0.1@9.2" } });
    expect(receiptOf(e)).toMatchObject({
      verdict: "fail",
      reasons: ["stale"],
      outcome: "refunded",
      logTx: "0.0.1@4.2",
      settleTx: "0.0.1@9.2",
    });
  });

  test("a pass refunded late names the refund", () => {
    const e = at("refunded_late", { txs: { log: "0.0.1@4.3", refund: "0.0.1@9.3" } });
    expect(receiptOf(e)).toMatchObject({ verdict: "pass", outcome: "refunded_late" });
    expect(receiptOf(e)?.settleTx).toBe("0.0.1@9.3");
  });

  test("an escrow that owes no receipt has none", () => {
    expect(receiptOf(at("passed"))).toBe(null);
  });
});

describe("receiptOf with an agent decision", () => {
  const decision = {
    verdict: "cancel",
    reason: "rate is far from the reference",
    model: "m",
    inputHash: "0xab",
    rate: { usdPerHbar: 0.2, source: "coingecko", at: "2026-12-05T09:00:00.000Z" },
    costMicroUsd: 12,
  } as const;

  test("an agent cancel is receipted as cancelled_by_agent with the decision hash", () => {
    const r = receiptOf(
      at("cancelled_by_agent", { decision, txs: { log: "0.0.1@4.1", refund: "0.0.1@5.1" } }),
    );
    expect(r?.verdict).toBe("cancelled_by_agent");
    expect(r?.settleTx).toBe("0.0.1@5.1");
    expect(r?.decisionHash).toBe(decisionHash(decision));
  });

  test("a pass with no decision carries no hash", () => {
    expect(receiptOf(at("paid_out"))?.decisionHash).toBeUndefined();
  });
});
