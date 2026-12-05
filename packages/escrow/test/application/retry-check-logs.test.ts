import { describe, expect, test } from "bun:test";
import { Permanent } from "@epitropos/shared-kernel";
import { FakeCheckLog, FakePayouts, FakeRefundClock, FixedClock, must } from "@epitropos/testing";
import { retryCheckLogs } from "../../src/application/retry-check-logs.ts";
import { runCheck } from "../../src/application/run-check.ts";
import type { SellerResponse } from "../../src/domain/check.ts";
import { RELEASE_POLICY } from "../../src/domain/policy.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { pid, stored, t0 } from "../support/escrows.ts";
import { promise } from "../support/promise.ts";

const now = new Date(t0.getTime() + 10_000);
const stale: SellerResponse = {
  status: 200,
  latencyMs: 420,
  timedOut: false,
  body: { hbarUsd: "0.2841", asOf: new Date(now.getTime() - 600_000).toISOString() },
};

const setup = () => ({
  store: new MemoryEscrowStore(),
  refundClock: new FakeRefundClock(),
  payouts: new FakePayouts(),
  checkLog: new FakeCheckLog(),
  clock: new FixedClock(now),
  retryBaseMs: 0,
  policy: RELEASE_POLICY,
});

// Runs a check whose log write fails (a Permanent error is not retried), leaving the escrow marked log pending.
const pendingCheck = async (deps: ReturnType<typeof setup>, n: number) => {
  await stored(deps.store, n, "clock_running");
  deps.checkLog.failNext(new Permanent("TOPIC_EXPIRED"));
  return runCheck(deps, pid(n), promise(), stale);
};

describe("retryCheckLogs", () => {
  test("writes the entry the check could not, keeps its tx and clears the mark", async () => {
    const deps = setup();
    expect((await pendingCheck(deps, 1)).logPending).toBe(true);
    deps.clock.advance(60_000);
    expect(await retryCheckLogs(deps)).toBe(1);
    const e = must(await deps.store.get(pid(1)));
    expect(e.logPending).toBe(false);
    expect(e.txs.log).toBe("0.0.1@4.1");
  });

  test("the late entry says what the check measured then, not what is true now", async () => {
    const deps = setup();
    await pendingCheck(deps, 1);
    deps.clock.advance(60_000);
    await retryCheckLogs(deps);
    expect(deps.checkLog.entries).toEqual([
      {
        paymentId: pid(1),
        seller: "rates.epitropos.eth",
        verdict: "fail",
        reasons: ["stale"],
        latencyMs: 420,
        ageSec: 600,
        price: { minor: 500_000_000n, asset: "HBAR" },
        // Every check keeps the fee, so the entry carries it even for a fail.
        fee: { minor: 25_000_000n, asset: "HBAR" },
        scheduleId: "0.0.5001",
        at: now,
      },
    ]);
  });

  test("a refused write stops the run; every entry stays pending for the next one", async () => {
    const deps = setup();
    await pendingCheck(deps, 1);
    await pendingCheck(deps, 2);
    deps.checkLog.failNext(new Permanent("TOPIC_EXPIRED"));
    expect(await retryCheckLogs(deps)).toBe(0);
    expect(deps.checkLog.entries).toHaveLength(0);
    expect(must(await deps.store.get(pid(1))).logPending).toBe(true);
    expect(must(await deps.store.get(pid(2))).logPending).toBe(true);
    expect(await retryCheckLogs(deps)).toBe(2);
  });

  test("nothing pending means no writes", async () => {
    const deps = setup();
    await stored(deps.store, 1, "paid_out");
    expect(await retryCheckLogs(deps)).toBe(0);
    expect(deps.checkLog.entries).toHaveLength(0);
  });
});
