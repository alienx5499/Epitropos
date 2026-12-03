import {
  type AccountId,
  type Clock,
  type PaymentId,
  Transient,
  withRetry,
} from "@epitropos/shared-kernel";
import { amend, canCancel, type Escrow, transition } from "../domain/escrow.ts";
import { splitPayment } from "../domain/fee.ts";
import { StaleWrite, UnknownEscrow } from "./errors.ts";
import type { EscrowStore, Payouts, RefundClock } from "./ports.ts";

export type SettlePassDeps = {
  readonly store: EscrowStore;
  readonly refundClock: RefundClock;
  readonly payouts: Payouts;
  readonly clock: Clock;
  readonly retryBaseMs?: number;
};

const GUARD_SEC = 20;

// Saves `next`; if another request moved the escrow first, returns null so the caller stops.
const claim = async (store: EscrowStore, next: Escrow, from: Escrow): Promise<Escrow | null> => {
  try {
    await store.save(next, from.version);
    return next;
  } catch (e) {
    if (e instanceof StaleWrite) return null;
    throw e;
  }
};

const reread = async (store: EscrowStore, id: PaymentId): Promise<Escrow> => {
  const e = await store.get(id);
  if (!e) throw new UnknownEscrow(id);
  return e;
};

// Order is fixed: the refund schedule is deleted before the seller is paid, so a refund that
// already ran can never be followed by a payout.
export const settlePass = async (
  deps: SettlePassDeps,
  paymentId: PaymentId,
  payTo: AccountId,
): Promise<Escrow> => {
  const e = await reread(deps.store, paymentId);
  if (e.state !== "passed" || e.scheduleId === null) return e;

  if (!canCancel(e, deps.clock.now(), GUARD_SEC)) {
    return (
      (await claim(deps.store, transition(e, "refunded_late"), e)) ?? reread(deps.store, paymentId)
    );
  }
  const cancelling = await claim(deps.store, transition(e, "cancelling"), e);
  if (!cancelling) return reread(deps.store, paymentId);

  const scheduleId = e.scheduleId;
  const result = await withRetry(() => deps.refundClock.cancel(scheduleId), {
    attempts: 3,
    baseMs: deps.retryBaseMs ?? 250,
    maxMs: 2000,
    isRetryable: (err) => err instanceof Transient && canCancel(e, deps.clock.now(), GUARD_SEC),
  });
  if (result.result === "already_executed") {
    const late = transition(cancelling, "refunded_late");
    await deps.store.save(late, cancelling.version);
    return late;
  }

  const deleted = amend(cancelling, { txs: { ...cancelling.txs, cancel: result.txId } });
  await deps.store.save(deleted, cancelling.version);

  const { fee, seller } = splitPayment(e.price);
  // A price at or under the fee floor leaves the seller nothing to send.
  const payout =
    seller.minor > 0n
      ? await deps.payouts.pay({ to: payTo, amount: seller, memo: `epitropos:payout:${paymentId}` })
      : null;
  const paid = transition(deleted, "paid_out", {
    txs: payout ? { ...deleted.txs, payout: payout.txId } : deleted.txs,
  });
  await deps.store.save(paid, deleted.version);

  const now = deps.clock.now();
  const txId = payout?.txId ?? result.txId;
  await deps.store.appendLedger({
    paymentId,
    at: now,
    payer: e.buyer,
    kind: "fee_income",
    amount: fee,
    txId,
  });
  if (payout) {
    await deps.store.appendLedger({
      paymentId,
      at: now,
      payer: e.buyer,
      kind: "payout",
      amount: seller,
      txId,
    });
  }
  return paid;
};
