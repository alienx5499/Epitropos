import { type Clock, safeErrorText } from "@epitropos/shared-kernel";
import { amend, type Escrow } from "../domain/escrow.ts";
import { splitPayment } from "../domain/fee.ts";
import { StaleWrite } from "./errors.ts";
import { finishPayout, payoutMemo } from "./payout.ts";
import type { EscrowStore, PayoutHistory, Payouts, ScheduleStatusReader } from "./ports.ts";
import type { ReputationMirror } from "./reputation-writer.ts";

export type RecoverPayoutsDeps = {
  readonly store: EscrowStore;
  readonly statusReader: ScheduleStatusReader;
  readonly history: PayoutHistory;
  readonly payouts: Payouts;
  readonly clock: Clock;
  readonly reputationMirror?: ReputationMirror;
};

// A Hedera transaction can reach consensus up to 120 s after its valid start; with mirror lag on
// top, after this long the mirror is the final word on whether an earlier payout landed.
export const RECOVER_AFTER_SEC = 180;

export const waited = (from: Date | null, now: Date) =>
  from !== null && now.getTime() - from.getTime() >= RECOVER_AFTER_SEC * 1000;

const due = (e: Escrow, now: Date) =>
  e.payTo !== null &&
  waited(e.expiresAt, now) &&
  (e.payoutTriedAt === null || waited(e.payoutTriedAt, now));

// Records the attempt before paying; a lost race means another run owns this escrow.
export const claimAttempt = async (
  store: EscrowStore,
  e: Escrow,
  now: Date,
): Promise<Escrow | null> => {
  const next = amend(e, { payoutTriedAt: now });
  try {
    await store.save(next, e.version);
    return next;
  } catch (err) {
    if (err instanceof StaleWrite) return null;
    throw err;
  }
};

const recover = async (deps: RecoverPayoutsDeps, e: Escrow): Promise<boolean> => {
  const payTo = e.payTo;
  if (payTo === null) return false;
  // Every earlier attempt began before expiry or at the last try, and lands within the wait after.
  const last = Math.max(e.expiresAt?.getTime() ?? 0, e.payoutTriedAt?.getTime() ?? 0);
  const sent = await deps.history.sentWithMemo({
    memo: payoutMemo(e.paymentId),
    to: payTo,
    amount: splitPayment(e.price).seller,
    from: e.createdAt,
    until: new Date(last + RECOVER_AFTER_SEC * 1000),
  });
  const claimed = await claimAttempt(deps.store, e, deps.clock.now());
  if (!claimed) return false;
  await finishPayout(deps, claimed, payTo, sent);
  return true;
};

// Finishes escrows whose refund schedule was deleted but whose seller was never paid: a payout
// that failed, or a function that stopped between the two. Schedules that ran are refunds and
// stay with reconcileRefunds.
export const recoverPayouts = async (deps: RecoverPayoutsDeps, limit = 50): Promise<number> => {
  const now = deps.clock.now();
  const stuck = (await deps.store.listByState(["cancelling"], limit)).filter((e) => due(e, now));
  const unknown = stuck.filter((e) => !e.txs.cancel && e.scheduleId !== null);
  const statuses =
    unknown.length > 0
      ? await deps.statusReader.statuses(unknown.map((e) => e.scheduleId as string))
      : new Map();
  const deleted = stuck.filter((e) => {
    if (e.txs.cancel) return true;
    const s = e.scheduleId === null ? undefined : statuses.get(e.scheduleId);
    return s?.deleted === true && s.executedAt === null;
  });

  let done = 0;
  for (const e of deleted) {
    try {
      if (await recover(deps, e)) done++;
    } catch (err) {
      console.warn(`payout recovery failed for ${e.paymentId}: ${safeErrorText(err)}`);
    }
  }
  return done;
};
