import {
  add,
  type Clock,
  safeErrorText,
  Transient,
  tinybar,
  withRetry,
} from "@epitropos/shared-kernel";
import { amend, type Escrow, newEscrow, transition } from "../domain/escrow.ts";
import { refundShare } from "../domain/fee.ts";
import type { SellerPromise } from "../domain/promise.ts";
import { claim, reread } from "./optimistic-save.ts";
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

const saveOrReread = async (store: EscrowStore, next: Escrow, from: Escrow): Promise<Escrow> =>
  (await claim(store, next, from)) ?? (await store.get(next.paymentId)) ?? next;

// Claimed before paying, so two callers can never both send it; recovery skips a claimed escrow.
// `sent` is a refund the mirror already shows for this escrow; it is booked instead of sent again.
export const refundDirect = async (
  deps: Pick<OpenEscrowDeps, "store" | "payouts" | "clock">,
  e: Escrow,
  sent: string | null = null,
): Promise<Escrow> => {
  const claimed = await claim(deps.store, amend(e, { payoutTriedAt: deps.clock.now() }), e);
  if (!claimed) return reread(deps.store, e.paymentId);
  const { txId } =
    sent !== null
      ? { txId: sent }
      : await deps.payouts.pay({ to: e.buyer, amount: e.price, memo: refundMemo(e) });
  return saveOrReread(
    deps.store,
    transition(claimed, "refunded_direct", { txs: { ...claimed.txs, refund: txId } }),
    claimed,
  );
};

const covered = async (deps: OpenEscrowDeps, e: Escrow): Promise<boolean> => {
  if (e.price.asset !== "HBAR") return true;
  return (await deps.balance.hbar()).minor >= add(e.price, RESERVE).minor;
};

// The expiry is fixed at purchase, so every retry builds the identical schedule and Hedera
// answers with the first id. An unknown outcome leaves the escrow opened for recoverOpened: a
// direct refund then could pay the buyer a second time when the first schedule runs.
export const startClock = async (deps: OpenEscrowDeps, escrow: Escrow): Promise<Escrow> => {
  const expiresAt = escrow.expiresAt;
  if (escrow.state !== "opened" || expiresAt === null) return escrow;
  if (!(await covered(deps, escrow))) return refundDirect(deps, escrow);

  let started: { scheduleId: string; txId: string };
  try {
    started = await withRetry(
      () =>
        deps.refundClock.start({
          paymentId: escrow.paymentId,
          buyer: escrow.buyer,
          // The schedule returns the price less the check fee, so a refund that fires by itself
          // still leaves Epitropos its fee.
          amount: refundShare(escrow.price).buyer,
          expiresAt,
        }),
      { attempts: 3, baseMs: deps.retryBaseMs ?? 250, maxMs: 2000 },
    );
  } catch (e) {
    if (e instanceof Transient) {
      console.warn(`refund clock unknown for ${escrow.paymentId}, left for recovery`);
      return escrow;
    }
    console.warn(
      `refund clock failed for ${escrow.paymentId}, refunding directly: ${safeErrorText(e)}`,
    );
    return refundDirect(deps, escrow);
  }
  return saveOrReread(
    deps.store,
    transition(escrow, "clock_running", {
      scheduleId: started.scheduleId,
      txs: { ...escrow.txs, schedule: started.txId },
    }),
    escrow,
  );
};

// Only the request that inserted the escrow starts its clock; a retry of the same payment
// returns what is stored, and recovery finishes an open that stopped half way.
export const openEscrow = async (
  deps: OpenEscrowDeps,
  settled: SettledPayment,
  p: SellerPromise,
): Promise<Escrow> => {
  const now = deps.clock.now();
  const draft = newEscrow(settled, p.name, now, p.payTo);
  const { inserted, escrow } = await deps.store.insertIfAbsent({
    ...draft,
    expiresAt: new Date(now.getTime() + p.refundAfterSec * 1000),
    txs: { payment: settled.txId },
  });
  return inserted ? startClock(deps, escrow) : escrow;
};
