import { type Clock, tinybar } from "@epitropos/shared-kernel";
import { amend, type Escrow, transition } from "../domain/escrow.ts";
import { StaleWrite } from "./errors.ts";
import type { EscrowStore, ScheduleStatusReader, TxFeeReader } from "./ports.ts";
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

// A lost race means another request already moved this escrow; the next run sees it again.
const trySave = async (store: EscrowStore, next: Escrow, from: Escrow): Promise<boolean> => {
  try {
    await store.save(next, from.version);
    return true;
  } catch (e) {
    if (e instanceof StaleWrite) return false;
    throw e;
  }
};

const bookRefund = async (deps: ReconcileDeps, e: Escrow, s: Status): Promise<Escrow | null> => {
  if (!s.executedAt || !s.txId) return null;
  const txs = { ...e.txs, refund: s.txId };
  const next =
    e.state === "failed"
      ? transition(e, "refunded", { txs })
      : e.state === "refunded_late"
        ? amend(e, { txs })
        : transition(e, "refunded_late", { txs });
  if (!(await trySave(deps.store, next, e))) return null;
  await deps.store.appendLedger({
    paymentId: e.paymentId,
    at: s.executedAt,
    payer: e.buyer,
    kind: "refund",
    amount: e.price,
    txId: s.txId,
  });
  await reportVerdict(deps, next, s.executedAt);
  return next;
};

const bookCost = async (deps: ReconcileDeps, e: Escrow, fees: Map<string, bigint>) => {
  const ids = escrowTxIds(e);
  if (needsRefundTx(e) || ids.some((id) => !fees.has(id))) return false;
  const total = ids.reduce((sum, id) => sum + (fees.get(id) ?? 0n), 0n);
  if (!(await trySave(deps.store, amend(e, { costed: true }), e))) return false;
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
    const next = s ? await bookRefund(deps, e, s) : null;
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
  for (const e of costable) if (await bookCost(deps, e, minor)) changed++;
  return changed;
};
