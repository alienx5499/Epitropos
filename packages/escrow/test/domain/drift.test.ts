import { describe, expect, test } from "bun:test";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import {
  heldHbar,
  type IncomingTransfer,
  scheduleMismatches,
  stuckRows,
  txKey,
  unmatchedPayments,
} from "../../src/domain/drift.ts";
import { type Escrow, type EscrowState, newEscrow } from "../../src/domain/escrow.ts";

const t0 = new Date("2026-12-05T09:00:00Z");
const buyer = parseAccountId("0.0.9001");
const row = (n: number, state: EscrowState = "clock_running", p: Partial<Escrow> = {}): Escrow => ({
  ...newEscrow(
    { paymentId: parsePaymentId(`0.0.123@1796210730.${n}`), payer: buyer, amount: tinybar(500n) },
    "s.eth",
    t0,
  ),
  state,
  scheduleId: `0.0.${5000 + n}`,
  expiresAt: new Date(t0.getTime() + 180_000),
  ...p,
});
const transfer = (txId: string, p: Partial<IncomingTransfer> = {}): IncomingTransfer => ({
  txId,
  senders: [buyer],
  amount: tinybar(500n),
  at: t0,
  ...p,
});

describe("txKey", () => {
  test("the mirror form and the padded or plain SDK form are one key", () => {
    expect(txKey("0.0.1-12-000000034")).toBe(txKey("0.0.1@12.34"));
    expect(txKey("0.0.1@12.000000034")).toBe("0.0.1@12.34");
  });
});

describe("unmatchedPayments", () => {
  test("a payment whose tx id is a row's payment id matches, padding aside", () => {
    expect(
      unmatchedPayments([transfer("0.0.123-1796210730-000000001")], [row(1)], new Set()),
    ).toEqual([]);
  });

  test("a matching id with another amount is reported, not accepted", () => {
    const [d] = unmatchedPayments(
      [transfer("0.0.123@1796210730.1", { amount: tinybar(400n) })],
      [row(1)],
      new Set(),
    );
    expect(d?.kind).toBe("unmatched_payment");
    expect(d?.detail).toContain("records 500 tinybar, chain shows 400 tinybar");
  });

  test("a top-up from a float account is left out", () => {
    const top = transfer("0.0.2@1796210799.5", { senders: ["0.0.2"] });
    expect(unmatchedPayments([top], [], new Set(["0.0.2"]))).toEqual([]);
  });

  test("same payer and amount nearby is named as a possible match but still unmatched", () => {
    const [d] = unmatchedPayments([transfer("0.0.77@1796210731.9")], [row(1)], new Set());
    expect(d?.txId).toBe("0.0.77@1796210731.9");
    expect(d?.paymentId).toBe(null);
    expect(d?.detail).toContain("0.0.123@1796210730.1 has the same payer and amount");
  });

  test("a payment nothing resembles says who sent what", () => {
    const [d] = unmatchedPayments(
      [transfer("0.0.77@1796210731.9", { senders: ["0.0.42"] })],
      [row(1)],
      new Set(),
    );
    expect(d?.detail).toBe("no row has this payment id (500 tinybar from 0.0.42)");
  });
});

describe("scheduleMismatches", () => {
  type Status = { executedAt: Date | null; deleted: boolean };
  const ran: Status = { executedAt: t0, deleted: false };
  const gone: Status = { executedAt: null, deleted: true };
  const pending: Status = { executedAt: null, deleted: false };

  test("a running clock whose schedule ran is healed by the refunds step", () => {
    const [d] = scheduleMismatches([row(1)], new Map([["0.0.5001", ran]]));
    expect(d).toMatchObject({ kind: "schedule_mismatch", scheduleId: "0.0.5001", fix: "refunds" });
  });

  test("a running clock whose schedule was deleted has no automatic fix", () => {
    const [d] = scheduleMismatches([row(1)], new Map([["0.0.5001", gone]]));
    expect(d).toMatchObject({ detail: "clock running, schedule deleted", fix: null });
  });

  test("a final row with a pending schedule is reported; unknown and consistent ones are not", () => {
    const rows = [
      row(1, "paid_out"),
      row(2, "paid_out"),
      row(3, "refunded"),
      row(4, "clock_running"),
    ];
    const s = new Map([
      ["0.0.5001", pending],
      ["0.0.5003", ran],
      ["0.0.5004", pending],
    ]);
    const out = scheduleMismatches(rows, s);
    expect(out.map((d) => d.detail)).toEqual(["paid_out, schedule still pending"]);
  });
});

describe("stuckRows", () => {
  test("only non-final rows past expiry and grace are stuck, each with its recovery step", () => {
    const late = new Date(t0.getTime() + 180_000 + 901_000);
    const rows = [
      row(1, "opened"),
      row(2, "cancelling"),
      row(3, "paid_out"),
      row(4, "clock_running", { expiresAt: late }),
    ];
    const out = stuckRows(rows, late, 900);
    expect(out.map((d) => [d.paymentId, d.fix])).toEqual([
      [row(1).paymentId, "opens"],
      [row(2).paymentId, "payouts"],
    ]);
    expect(out[0]?.detail).toBe("opened 15 min past expiry");
  });
});

describe("heldHbar", () => {
  test("sums HBAR of non-final rows only", () => {
    expect(heldHbar([row(1), row(2, "failed"), row(3, "paid_out")])).toBe(1000n);
  });
});
