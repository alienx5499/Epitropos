import {
  FakeCheckLog,
  FakeJudge,
  FakePayoutHistory,
  FakePayouts,
  FakeReferenceRate,
  FakeRefundClock,
  FakeStatusReader,
  FixedClock,
} from "@epitropos/testing";
import { runCheck } from "../../src/application/run-check.ts";
import type { SellerResponse } from "../../src/domain/check.ts";
import { RELEASE_POLICY } from "../../src/domain/policy.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { pid, t0 } from "./escrows.ts";
import { promise } from "./promise.ts";

export const now = new Date(t0.getTime() + 10_000);
export const answer: SellerResponse = {
  status: 200,
  latencyMs: 300,
  timedOut: false,
  body: { hbarUsd: "0.0750", asOf: new Date(now.getTime() - 5000).toISOString() },
};

export const setup = (verdict: "trust" | "cancel" = "trust", costMicroUsd = 0) => {
  const order: string[] = [];
  return {
    order,
    store: new MemoryEscrowStore(),
    refundClock: new FakeRefundClock(order),
    payouts: new FakePayouts(order),
    checkLog: new FakeCheckLog(),
    history: new FakePayoutHistory(),
    statusReader: new FakeStatusReader(),
    clock: new FixedClock(now),
    retryBaseMs: 0,
    policy: RELEASE_POLICY,
    judge: new FakeJudge(verdict, costMicroUsd),
    rate: new FakeReferenceRate(),
  };
};
export type Setup = ReturnType<typeof setup>;
export const withAgent = (d: Setup) => ({
  ...d,
  agent: { judge: d.judge, rate: d.rate },
});

export const run = (d: Setup, n = 1) => runCheck(withAgent(d), pid(n), promise(), answer);
