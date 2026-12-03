import { describe, expect, test } from "bun:test";
import { Permanent } from "@epitropos/shared-kernel";
import { FakeCheckLog, FakePayouts, FakeRefundClock, FixedClock, must } from "@epitropos/testing";
import { UnknownEscrow } from "../../src/application/errors.ts";
import { runCheck } from "../../src/application/run-check.ts";
import type { SellerResponse } from "../../src/domain/check.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { pid, stored, t0 } from "../support/escrows.ts";
import { promise } from "../support/promise.ts";

const now = new Date(t0.getTime() + 10_000);
const answer = (asOfSecAgo: number, latencyMs = 300): SellerResponse => ({
  status: 200,
  latencyMs,
  timedOut: false,
  body: { hbarUsd: "0.2841", asOf: new Date(now.getTime() - asOfSecAgo * 1000).toISOString() },
});

const setup = () => {
  const order: string[] = [];
  return {
    order,
    store: new MemoryEscrowStore(),
    refundClock: new FakeRefundClock(order),
    payouts: new FakePayouts(order),
    checkLog: new FakeCheckLog(),
    clock: new FixedClock(now),
    retryBaseMs: 0,
  };
};

describe("runCheck", () => {
  test("a pass settles: cancel, then pay, then paid_out, with one log entry", async () => {
    const deps = setup();
    await stored(deps.store, 1, "clock_running");
    const e = await runCheck(deps, pid(1), promise(), answer(5));
    expect(deps.order).toEqual(["cancel", "pay"]);
    expect(e.state).toBe("paid_out");
    expect(e.verdict).toEqual({ kind: "pass" });
    expect(deps.checkLog.entries).toHaveLength(1);
    const entry = must(deps.checkLog.entries[0]);
    expect(entry).toMatchObject({
      paymentId: pid(1),
      seller: "rates.epitropos.eth",
      verdict: "pass",
      reasons: [],
      latencyMs: 300,
      ageSec: 5,
      scheduleId: "0.0.5001",
    });
    expect(entry.fee.minor).toBe(25_000_000n);
    expect(e.txs.log).toBe("0.0.1@4.1");
    expect(e.logPending).toBe(false);
  });

  test("a fail sends nothing to Hedera but the log and stays failed", async () => {
    const deps = setup();
    await stored(deps.store, 1, "clock_running");
    const e = await runCheck(deps, pid(1), promise(), answer(600));
    expect(deps.order).toHaveLength(0);
    expect(e.state).toBe("failed");
    expect(e.verdict).toEqual({ kind: "fail", reasons: ["stale"] });
    expect(must(deps.checkLog.entries[0]).reasons).toEqual(["stale"]);
    expect(must(deps.checkLog.entries[0]).fee.minor).toBe(0n);
  });

  test("a failing log still settles and marks the escrow logPending", async () => {
    const deps = setup();
    await stored(deps.store, 1, "clock_running");
    deps.checkLog.failNext(new Permanent("TOPIC_EXPIRED"));
    const e = await runCheck(deps, pid(1), promise(), answer(5));
    expect(e.state).toBe("paid_out");
    expect(e.logPending).toBe(true);
    expect(await deps.store.get(pid(1))).toEqual(e);
  });

  test("an escrow refunded directly is not judged again", async () => {
    const deps = setup();
    const before = await stored(deps.store, 1, "refunded_direct");
    expect(await runCheck(deps, pid(1), promise(), answer(5))).toEqual(before);
    expect(deps.checkLog.entries).toHaveLength(0);
  });

  test("an unknown payment id throws UnknownEscrow", async () => {
    await expect(runCheck(setup(), pid(9), promise(), answer(5))).rejects.toThrow(UnknownEscrow);
  });
});
