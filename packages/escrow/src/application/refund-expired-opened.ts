import { type Clock, safeErrorText } from "@epitropos/shared-kernel";
import type { Escrow } from "../domain/escrow.ts";
import { splitPayment } from "../domain/fee.ts";
import { sentBefore } from "./mirror-sent.ts";
import { refundDirect, refundMemo } from "./open-escrow.ts";
import { payoutMemo } from "./payout.ts";
import type { EscrowStore, PayoutHistory, Payouts, ScheduleHistory } from "./ports.ts";
import { RECOVER_AFTER_SEC, waited } from "./recover-payouts.ts";

export type RefundExpiredDeps = {
  readonly store: EscrowStore;
  readonly payouts: Payouts;
  readonly history: PayoutHistory;
  readonly schedules: ScheduleHistory;
  readonly clock: Clock;
};

// What a run would do with one stuck escrow: refund it, book a refund the mirror already shows,
// or leave it for a person with the reason.
export type ExpiredPlan =
  | { escrow: Escrow; action: "refund"; sent: null }
  | { escrow: Escrow; action: "book"; sent: string }
  | { escrow: Escrow; action: "skip"; reason: string };

const untouched = (e: Escrow) =>
  e.scheduleId === null && !e.txs.schedule && !e.txs.payout && !e.txs.refund;

// Rows from before the expiry was kept count from their purchase.
const deadline = (e: Escrow) => e.expiresAt ?? e.createdAt;

// Hedera refuses a schedule that expires before consensus, so once the expiry and the wait have
// passed no schedule can still land and the mirror shows every earlier attempt. Escrows in the
// guard window recoverOpened leaves alone are picked up here once that wait is over.
const due = (e: Escrow, now: Date) =>
  untouched(e) &&
  waited(deadline(e), now) &&
  (e.payoutTriedAt === null || waited(e.payoutTriedAt, now));

const planOne = async (deps: RefundExpiredDeps, e: Escrow, now: Date): Promise<ExpiredPlan> => {
  // Without a recorded expiry nobody knows when a schedule could still run, so a person decides.
  if (e.expiresAt === null) return { escrow: e, action: "skip", reason: "no expiry recorded" };
  // Every earlier attempt began before expiry or at the last claim, and lands within the wait after.
  const last = Math.max(deadline(e).getTime(), e.payoutTriedAt?.getTime() ?? 0);
  const memo = refundMemo(e);
  // Search up to now, not only the expected window, so a late schedule is never missed.
  const until = new Date(Math.max(last + RECOVER_AFTER_SEC * 1000, now.getTime()));
  const schedule = await deps.schedules.createdWithMemo({ memo, from: e.createdAt, until });
  if (schedule) return { escrow: e, action: "skip", reason: `schedule ${schedule} exists` };
  if (e.payTo !== null) {
    const q = { memo: payoutMemo(e.paymentId), to: e.payTo, amount: splitPayment(e.price).seller };
    const payout = await sentBefore(deps.history, e, q, last);
    if (payout) return { escrow: e, action: "skip", reason: `payout ${payout} was sent` };
  }
  const sent = await sentBefore(deps.history, e, { memo, to: e.buyer, amount: e.price }, last);
  return sent ? { escrow: e, action: "book", sent } : { escrow: e, action: "refund", sent: null };
};

// Lists opened escrows past expiry with no schedule, payout or refund recorded, each checked on
// the mirror. A mirror that cannot tell makes it a skip, never a refund.
export const planExpiredOpened = async (
  deps: RefundExpiredDeps,
  limit = 50,
): Promise<ExpiredPlan[]> => {
  const now = deps.clock.now();
  const stuck = (await deps.store.listByState(["opened"], limit)).filter((e) => due(e, now));
  const plans: ExpiredPlan[] = [];
  // Sequential on purpose: a few stuck escrows at most, and the mirror rate limits bursts.
  for (const e of stuck) {
    try {
      plans.push(await planOne(deps, e, now));
    } catch (err) {
      plans.push({ escrow: e, action: "skip", reason: `mirror unsure: ${safeErrorText(err)}` });
    }
  }
  return plans;
};

// Refunds the buyer of each opened escrow that expired without a refund clock. The claim stays on
// an unknown outcome, so the next run waits, asks the mirror and books instead of paying twice.
export const refundExpiredOpened = async (deps: RefundExpiredDeps, limit = 50): Promise<number> => {
  let done = 0;
  for (const p of await planExpiredOpened(deps, limit)) {
    if (p.action === "skip") {
      console.warn(`expired open ${p.escrow.paymentId} needs a person: ${p.reason}`);
      continue;
    }
    try {
      if ((await refundDirect(deps, p.escrow, p.sent)).state === "refunded_direct") done++;
    } catch (err) {
      console.warn(`expired open refund failed for ${p.escrow.paymentId}: ${safeErrorText(err)}`);
    }
  }
  return done;
};
