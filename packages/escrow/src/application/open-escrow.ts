import { add, type Clock, safeErrorText, tinybar, withRetry } from "@epitropos/shared-kernel";
import { type Escrow, newEscrow, transition } from "../domain/escrow.ts";
import type { SellerPromise } from "../domain/promise.ts";
import { StaleWrite } from "./errors.ts";
import type { EscrowBalance, EscrowStore, Payouts, RefundClock, SettledPayment } from "./ports.ts";

export type OpenEscrowDeps = {
  readonly store: EscrowStore;
  readonly refundClock: RefundClock;
  readonly payouts: Payouts;
  readonly balance: EscrowBalance;
  readonly clock: Clock;
  readonly retryBaseMs?: number;
};

// Fees of the open escrows come out of this, so the scheduled refund can never bounce.
const RESERVE = tinybar(100_000_000n);

export const refundMemo = (e: Escrow) => `epitropos:refund:${e.paymentId}`;

const saveOrReread = async (store: EscrowStore, next: Escrow, from: Escrow): Promise<Escrow> => {
  try {
    await store.save(next, from.version);
    return next;
  } catch (e) {
    if (!(e instanceof StaleWrite)) throw e;
    return (await store.get(next.paymentId)) ?? next;
  }
};

const refundDirect = async (deps: OpenEscrowDeps, e: Escrow): Promise<Escrow> => {
  const { txId } = await deps.payouts.pay({ to: e.buyer, amount: e.price, memo: refundMemo(e) });
  return saveOrReread(
    deps.store,
    transition(e, "refunded_direct", { txs: { ...e.txs, refund: txId } }),
    e,
  );
};

const covered = async (deps: OpenEscrowDeps, e: Escrow): Promise<boolean> => {
  if (e.price.asset !== "HBAR") return true;
  return (await deps.balance.hbar()).minor >= add(e.price, RESERVE).minor;
};

export const openEscrow = async (
  deps: OpenEscrowDeps,
  settled: SettledPayment,
  p: SellerPromise,
): Promise<Escrow> => {
  const now = deps.clock.now();
  const draft = newEscrow(settled, p.name, now, p.payTo);
  const { escrow } = await deps.store.insertIfAbsent({
    ...draft,
    txs: { payment: settled.txId },
  });
  if (escrow.state !== "opened") return escrow;
  if (!(await covered(deps, escrow))) return refundDirect(deps, escrow);

  const expiresAt = new Date(now.getTime() + p.refundAfterSec * 1000);
  let started: { scheduleId: string; txId: string };
  try {
    // The memo makes a repeated start an identical schedule, which Hedera refuses with the first id.
    started = await withRetry(
      () =>
        deps.refundClock.start({
          paymentId: escrow.paymentId,
          buyer: escrow.buyer,
          amount: escrow.price,
          expiresAt,
        }),
      { attempts: 3, baseMs: deps.retryBaseMs ?? 250, maxMs: 2000 },
    );
  } catch (e) {
    console.warn(
      `refund clock failed for ${escrow.paymentId}, refunding directly: ${safeErrorText(e)}`,
    );
    return refundDirect(deps, escrow);
  }
  return saveOrReread(
    deps.store,
    transition(escrow, "clock_running", {
      scheduleId: started.scheduleId,
      expiresAt,
      txs: { ...escrow.txs, schedule: started.txId },
    }),
    escrow,
  );
};
