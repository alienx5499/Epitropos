import { describe, expect, test } from "bun:test";
import { tinybar } from "@epitropos/shared-kernel";
import {
  type ChainHistory,
  type ChainSchedule,
  type ChainVerdict,
  planRebuild,
} from "../../src/application/rebuild-plan.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { buyer, pid, stored, t0 } from "../support/escrows.ts";

const FEE_PAYER = "0.0.123";
const payment = (n: number, senders: string[] = [buyer, FEE_PAYER]) => ({
  // The mirror pads nanos; the memo keeps the id as the app wrote it.
  txId: `0.0.123@1796210730.00000000${n}`,
  senders,
  amount: tinybar(500_000_000n),
  at: t0,
});
const schedule = (n: number, p: Partial<ChainSchedule> = {}): ChainSchedule => ({
  scheduleId: `0.0.${5000 + n}`,
  memo: `epitropos:refund:${pid(n)}`,
  createdStamp: `1796210731.00000000${n}`,
  executedStamp: null,
  deleted: false,
  expiresAt: new Date(t0.getTime() + 180_000),
  ...p,
});
const verdict = (n: number, kind: "pass" | "fail"): ChainVerdict => ({
  paymentId: pid(n),
  seller: "weather.epitropos.eth",
  verdict: kind,
  reasons: kind === "fail" ? ["stale"] : [],
  latencyMs: 300,
  ageSec: 12,
  at: t0,
  logTx: `0.0.1@1796210740.${n}`,
});
const chain = (p: Partial<ChainHistory>): ChainHistory => ({
  payments: [],
  schedules: [],
  debits: [],
  verdicts: [],
  ...p,
});

describe("planRebuild", () => {
  test("a paid out escrow is rebuilt with its seller, payee, verdict and every tx id", () => {
    const [plan] = planRebuild(
      chain({
        payments: [payment(1)],
        schedules: [schedule(1, { deleted: true })],
        debits: [
          {
            txId: "0.0.11640687@1796210790.1",
            memo: `epitropos:payout:${pid(1)}`,
            credits: [
              { account: "0.0.3", amount: 9000n },
              { account: "0.0.7001", amount: 475_000_000n },
            ],
          },
        ],
        verdicts: [verdict(1, "pass")],
      }),
      [],
    );
    expect(plan?.action).toBe("write");
    expect(plan?.escrow).toMatchObject({
      paymentId: pid(1),
      buyer,
      seller: "weather.epitropos.eth",
      payTo: "0.0.7001",
      state: "paid_out",
      scheduleId: "0.0.5001",
      verdict: { kind: "pass" },
      txs: {
        payment: pid(1),
        schedule: "1796210731.000000001",
        payout: "0.0.11640687@1796210790.1",
        log: "0.0.1@1796210740.1",
      },
    });
  });

  test("an executed schedule is a refund: refunded after a fail, refunded_late otherwise", () => {
    const ran = { executedStamp: "1796210911.000000002" };
    const plans = planRebuild(
      chain({
        payments: [payment(1), payment(2)],
        schedules: [schedule(1, ran), schedule(2, ran)],
        verdicts: [verdict(1, "fail")],
      }),
      [],
    );
    expect(plans.map((p) => p.escrow?.state)).toEqual(["refunded", "refunded_late"]);
    expect(plans[0]?.escrow?.txs.refund).toBe("1796210911.000000002");
  });

  test("direct and agent refunds are read from their memos", () => {
    const plans = planRebuild(
      chain({
        payments: [payment(1), payment(2)],
        debits: [
          { txId: "0.0.1@9.1", memo: `epitropos:refund:${pid(1)}`, credits: [] },
          { txId: "0.0.1@9.2", memo: `epitropos:cancelled-by-agent:${pid(2)}`, credits: [] },
        ],
      }),
      [],
    );
    expect(plans.map((p) => p.escrow?.state)).toEqual(["refunded_direct", "cancelled_by_agent"]);
  });

  test("a pending schedule is a running clock, or failed once a fail verdict is logged", () => {
    const plans = planRebuild(
      chain({
        payments: [payment(1), payment(2)],
        schedules: [schedule(1), schedule(2)],
        verdicts: [verdict(2, "fail")],
      }),
      [],
    );
    expect(plans.map((p) => p.escrow?.state)).toEqual(["clock_running", "failed"]);
  });

  test("anything the chain does not prove is skipped with its reason", () => {
    const plans = planRebuild(
      chain({
        payments: [payment(1), payment(2), payment(3, ["0.0.8", "0.0.9", FEE_PAYER]), payment(4)],
        schedules: [schedule(1, { deleted: true }), schedule(3), schedule(4), schedule(5)],
        verdicts: [verdict(4, "pass")],
      }),
      [],
    );
    expect(plans.map((p) => [p.action, p.reason])).toEqual([
      ["skip", "schedule deleted but no payout found in the window"],
      ["skip", "payer is ambiguous"],
      ["skip", "passed with a schedule still pending"],
      ["skip", "payment not in the window"],
    ]);
  });

  test("a payment no memo or log names, like a top-up, is not turned into a row", () => {
    expect(planRebuild(chain({ payments: [payment(1)] }), [])).toEqual([]);
  });

  test("a stored row is never overwritten: the same is exists, a difference is a conflict", async () => {
    const mem = new MemoryEscrowStore();
    const same = await stored(mem, 1, "clock_running");
    const other = await stored(mem, 2, "paid_out");
    const plans = planRebuild(
      chain({ payments: [payment(1), payment(2)], schedules: [schedule(1), schedule(2)] }),
      [same, other],
    );
    expect(plans.map((p) => [p.action, p.reason])).toEqual([
      ["exists", "clock_running"],
      ["conflict", "stored paid_out, chain says clock_running"],
    ]);
  });
});
