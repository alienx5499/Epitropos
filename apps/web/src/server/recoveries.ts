import {
  type Healers,
  type PayoutHistory,
  reconcileRefunds,
  recoverAgentCancels,
  recoverOpened,
  recoverPayouts,
  refundExpiredOpened,
  type ScheduleHistory,
  type ScheduleStatusReader,
  type TxFeeReader,
} from "@epitropos/escrow";
import type { PaidCallDeps } from "./paid-call.ts";

type Mirror = ScheduleStatusReader & TxFeeReader & PayoutHistory & ScheduleHistory;

// The safe recovery steps, each bound to its dependencies once, so the reconcile run and the
// drift audit call the very same functions.
export const recoveries = (deps: PaidCallDeps, mirror: Mirror) => ({
  opens: () => recoverOpened(deps, 50),
  expiredOpens: () =>
    refundExpiredOpened(
      {
        store: deps.store,
        payouts: deps.payouts,
        history: mirror,
        schedules: mirror,
        clock: deps.clock,
      },
      50,
    ),
  refunds: () =>
    reconcileRefunds(
      {
        store: deps.store,
        statusReader: mirror,
        feeReader: mirror,
        clock: deps.clock,
        reputationMirror: deps.reputationMirror,
      },
      50,
    ),
  payouts: () =>
    recoverPayouts(
      {
        store: deps.store,
        statusReader: mirror,
        history: mirror,
        payouts: deps.payouts,
        clock: deps.clock,
        reputationMirror: deps.reputationMirror,
      },
      50,
    ),
  agentCancels: () =>
    recoverAgentCancels(
      {
        store: deps.store,
        refundClock: deps.refundClock,
        payouts: deps.payouts,
        history: mirror,
        statusReader: mirror,
        clock: deps.clock,
        reputationMirror: deps.reputationMirror,
      },
      50,
    ),
});

// A stuck open is either still able to get its clock or past expiry, so both open steps run.
export const healersOf = (r: ReturnType<typeof recoveries>): Healers => ({
  opens: async () => (await r.opens()) + (await r.expiredOpens()),
  refunds: r.refunds,
  payouts: r.payouts,
  agent_cancels: r.agentCancels,
});
