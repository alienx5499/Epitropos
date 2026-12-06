import { type Clock, tinybar } from "@epitropos/shared-kernel";
import { amend, type Escrow, transition } from "../domain/escrow.ts";
import { claim } from "./optimistic-save.ts";
import type { EscrowStore, ScheduleStatusReader, TxFeeReader } from "./ports.ts";
import { bookRefund } from "./refund-booking.ts";
import { type ReputationMirror, reportVerdict } from "./reputation-writer.ts";

export type ReconcileDeps = {
  readonly store: EscrowStore;
  readonly statusReader: ScheduleStatusReader;
  readonly feeReader: TxFeeReader;
  readonly clock: Clock;
  readonly reputationMirror?: ReputationMirror;
};

type Status = { executedAt: Date | null; deleted: boolean; txId: string | null };

// The buyer pays for the payment transaction and the receipt lives on another chain; every other
// one is a Hedera transaction paid by the escrow account.
const escrowTxIds = (e: Escrow): string[] =>
  Object.entries(e.txs).flatMap(([kind, id]) =>
    kind !== "payment" && kind !== "receipt" && id ? [id] : [],
  );

const needsRefundTx = (e: Escrow) => e.state === "refunded_late" && !e.txs.refund;

const recordExecutedRefund = async (
  deps: ReconcileDeps,
  e: Escrow,
  s: Status,
): Promise<Escrow | null> => {
  if (!s.executedAt || !s.txId) return null;
  const txs = { ...e.txs, refund: s.txId };
  const next =
    e.state === "failed"
      ? transition(e, "refunded", { txs })
      : e.state === "refunded_late"
        ? amend(e, { txs })
        : transition(e, "refunded_late", { txs });
  // A lost race means another request already moved this escrow; the next run sees it again.
  if (!(await claim(deps.store, next, e))) return null;
  await bookRefund(deps.store, e, s.executedAt, s.txId);
  await reportVerdict(deps, next, s.executedAt);
  return next;
};

const bookCost = async (deps: ReconcileDeps, e: Escrow, fees: Map<string, bigint>) => {
  const ids = escrowTxIds(e);
  if (needsRefundTx(e) || ids.some((id) => !fees.has(id))) return false;
  const total = ids.reduce((sum, id) => sum + (fees.get(id) ?? 0n), 0n);
  if (!(await claim(deps.store, amend(e, { costed: true }), e))) return false;
  await deps.store.appendLedger({
    paymentId: e.paymentId,
    at: deps.clock.now(),
    payer: e.buyer,
    kind: "cost",
    amount: tinybar(total),
    txId: e.txs.schedule ?? ids[0] ?? e.paymentId,
  });
  return true;
};

// Marks refunds Hedera ran by itself and books each finished escrow's fees, with one batched
// mirror read per kind instead of one per escrow.
export const reconcileRefunds = async (deps: ReconcileDeps, limit = 50): Promise<number> => {
  const [open, uncosted] = await Promise.all([
    deps.store.listByState(
      ["clock_running", "failed", "passed", "cancelling", "awaiting_approval"],
      limit,
    ),
    deps.store.listUncosted(limit),
  ]);
  const watch = [...open, ...uncosted.filter(needsRefundTx)].filter((e) => e.scheduleId !== null);
  const statuses =
    watch.length > 0
      ? await deps.statusReader.statuses(watch.map((e) => e.scheduleId as string))
      : new Map<string, Status>();

  let changed = 0;
  const refreshed = new Map<string, Escrow>();
  for (const e of watch) {
    const s = statuses.get(e.scheduleId as string);
    const next = s ? await recordExecutedRefund(deps, e, s) : null;
    if (next) {
      changed++;
      refreshed.set(e.paymentId, next);
    }
  }

  const costable = uncosted
    .map((e) => refreshed.get(e.paymentId) ?? e)
    .filter((e) => !needsRefundTx(e));
  const ids = costable.flatMap(escrowTxIds);
  if (ids.length === 0) return changed;
  const fees = await deps.feeReader.fees(ids);
  const minor = new Map([...fees].map(([id, m]) => [id, m.minor]));
  // Each escrow is claimed by version and writes its own row, so they can book side by side.
  const booked = await Promise.allSettled(costable.map((e) => bookCost(deps, e, minor)));
  for (const r of booked) if (r.status === "fulfilled" && r.value) changed++;
  const failed = booked.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  return changed;
};
