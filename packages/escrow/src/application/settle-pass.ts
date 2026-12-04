import {
  type AccountId,
  type Clock,
  type Money,
  type PaymentId,
  Transient,
  withRetry,
} from "@epitropos/shared-kernel";
import { amend, canCancel, type Escrow, transition } from "../domain/escrow.ts";
import { StaleWrite, UnknownEscrow } from "./errors.ts";
import { finishPayout } from "./payout.ts";
import type { EscrowStore, Payouts, RefundClock } from "./ports.ts";
import type { ReputationMirror } from "./reputation-writer.ts";

export type SettlePassDeps = {
  readonly store: EscrowStore;
  readonly refundClock: RefundClock;
  readonly payouts: Payouts;
  readonly clock: Clock;
  readonly retryBaseMs?: number;
  readonly reputationMirror?: ReputationMirror;
};

const GUARD_SEC = 20;

// Saves `next`; if another request moved the escrow first, returns null so the caller stops.
export const claim = async (
  store: EscrowStore,
  next: Escrow,
  from: Escrow,
): Promise<Escrow | null> => {
  try {
    await store.save(next, from.version);
    return next;
  } catch (e) {
    if (e instanceof StaleWrite) return null;
    throw e;
  }
};

export const reread = async (store: EscrowStore, id: PaymentId): Promise<Escrow> => {
  const e = await store.get(id);
  if (!e) throw new UnknownEscrow(id);
  return e;
};

// Retried while Hedera is busy and the schedule can still be deleted before it runs on its own.
export const deleteSchedule = (deps: SettlePassDeps, e: Escrow, scheduleId: string) =>
  withRetry(() => deps.refundClock.cancel(scheduleId), {
    attempts: 3,
    baseMs: deps.retryBaseMs ?? 250,
    maxMs: 2000,
    isRetryable: (err) => err instanceof Transient && canCancel(e, deps.clock.now(), GUARD_SEC),
  });

// Order is fixed: the refund schedule is deleted before the seller is paid, so a refund that
// already ran can never be followed by a payout.
// With a cap, the claim also reserves the price against the seller's cap in one atomic step and,
// when it does not fit, parks the escrow awaiting approval instead of paying.
export const settlePass = async (
  deps: SettlePassDeps,
  paymentId: PaymentId,
  payTo: AccountId,
  sellerCap: Money | null = null,
): Promise<Escrow> => {
  const e = await reread(deps.store, paymentId);
  if (e.state !== "passed" || e.scheduleId === null) return e;

  if (!canCancel(e, deps.clock.now(), GUARD_SEC)) {
    return (
      (await claim(deps.store, transition(e, "refunded_late"), e)) ?? reread(deps.store, paymentId)
    );
  }
  const toCancelling = transition(e, "cancelling");
  if (sellerCap !== null) {
    let fits: boolean;
    try {
      fits = await deps.store.saveWithinSellerCap(toCancelling, e.version, sellerCap);
    } catch (err) {
      if (err instanceof StaleWrite) return reread(deps.store, paymentId);
      throw err;
    }
    if (!fits) {
      const held = await claim(deps.store, transition(e, "awaiting_approval"), e);
      return held ?? reread(deps.store, paymentId);
    }
  } else if (!(await claim(deps.store, toCancelling, e))) {
    return reread(deps.store, paymentId);
  }
  const cancelling = toCancelling;

  const scheduleId = e.scheduleId;
  const result = await deleteSchedule(deps, e, scheduleId);
  if (result.result === "already_executed") {
    const late = transition(cancelling, "refunded_late");
    await deps.store.save(late, cancelling.version);
    return late;
  }

  const deleted = amend(cancelling, { txs: { ...cancelling.txs, cancel: result.txId } });
  await deps.store.save(deleted, cancelling.version);
  return finishPayout(deps, deleted, payTo);
};
