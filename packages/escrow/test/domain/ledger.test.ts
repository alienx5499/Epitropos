import { describe, expect, test } from "bun:test";
import { parseAccountId, parsePaymentId, tinybar, usdc6 } from "@epitropos/shared-kernel";
import { type LedgerEntry, totals } from "../../src/domain/ledger.ts";

const at = new Date("2026-12-05T09:00:00Z");
const row = (kind: LedgerEntry["kind"], payer: string, minor: bigint, n = 1): LedgerEntry => ({
  paymentId: parsePaymentId(`0.0.1@1796210730.${n}`),
  at,
  payer: parseAccountId(payer),
  kind,
  amount: tinybar(minor),
  txId: `0.0.1@1796210730.${n}`,
});

const builders = new Set(["0.0.9002", "0.0.9003"]);

describe("totals", () => {
  const fees = [
    row("fee_income", "0.0.9002", 25_000_000n, 1),
    row("fee_income", "0.0.9003", 25_000_000n, 2),
    row("fee_income", "0.0.9001", 30_000_000n, 3),
  ];

  test("splits three fee rows into builder and outside income", () => {
    const t = totals(fees, builders);
    expect(t.allIncome).toEqual(tinybar(80_000_000n));
    expect(t.outsideIncome).toEqual(tinybar(30_000_000n));
    expect(t.outsidePayers).toEqual(["0.0.9001"]);
  });

  test("costs reduce net", () => {
    const t = totals([...fees, row("cost", "0.0.1", 12_000_000n, 4)], builders);
    expect(t.costs).toEqual(tinybar(12_000_000n));
    expect(t.net.minor).toBe(68_000_000n);
  });

  test("inference cost is its own line and also reduces net", () => {
    const t = totals(
      [
        ...fees,
        row("cost", "0.0.1", 12_000_000n, 4),
        row("inference_cost", "0.0.1", 3_000_000n, 5),
      ],
      builders,
    );
    expect(t.costs).toEqual(tinybar(12_000_000n));
    expect(t.inferenceCosts).toEqual(tinybar(3_000_000n));
    expect(t.net.minor).toBe(65_000_000n);
    expect(t.outsideIncome).toEqual(tinybar(30_000_000n));
  });

  test("net goes negative when costs exceed income", () => {
    const t = totals([row("fee_income", "0.0.9001", 5n), row("cost", "0.0.1", 12n, 2)], builders);
    expect(t.net.minor).toBe(-7n);
  });

  test("refunds and payouts are not income and not costs", () => {
    const t = totals(
      [row("refund", "0.0.9001", 500_000_000n), row("payout", "0.0.7001", 475_000_000n, 2)],
      builders,
    );
    expect(t.allIncome.minor).toBe(0n);
    expect(t.costs.minor).toBe(0n);
    expect(t.outsidePayers).toEqual([]);
  });

  test("a payer who paid twice is listed once, in first seen order", () => {
    const t = totals(
      [
        row("fee_income", "0.0.9005", 1n, 1),
        row("fee_income", "0.0.9004", 1n, 2),
        row("fee_income", "0.0.9005", 1n, 3),
      ],
      builders,
    );
    expect(t.outsidePayers).toEqual(["0.0.9005", "0.0.9004"]);
  });

  test("no rows gives all zero", () => {
    const t = totals([], builders);
    expect(t.allIncome).toEqual(tinybar(0n));
    expect(t.outsideIncome).toEqual(tinybar(0n));
    expect(t.costs).toEqual(tinybar(0n));
    expect(t.net).toEqual(tinybar(0n));
    expect(t.outsidePayers).toEqual([]);
  });

  test("a row that is not HBAR is refused", () => {
    const bad = { ...row("fee_income", "0.0.9001", 1n), amount: usdc6("0.0.429274", 1n) };
    expect(() => totals([bad], builders)).toThrow(TypeError);
  });

  test("100k rows finish in one quick pass", () => {
    const rows = Array.from({ length: 100_000 }, (_, i) =>
      row("fee_income", i % 3 === 0 ? "0.0.9001" : "0.0.9002", 1n, i + 1),
    );
    const start = performance.now();
    const t = totals(rows, builders);
    expect(performance.now() - start).toBeLessThan(200);
    expect(t.allIncome.minor).toBe(100_000n);
    expect(t.outsideIncome.minor).toBe(33_334n);
  });
});
