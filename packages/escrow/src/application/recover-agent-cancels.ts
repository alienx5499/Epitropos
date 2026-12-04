import { safeErrorText } from "@epitropos/shared-kernel";
import { amend, type Escrow, transition } from "../domain/escrow.ts";
import { agentCancelMemo, finishAgentCancel } from "./agent-cancel.ts";
import type { PayoutHistory, ScheduleStatusReader } from "./ports.ts";
import { claimAttempt, RECOVER_AFTER_SEC, waited } from "./recover-payouts.ts";
import { deleteSchedule, type SettlePassDeps } from "./settle-pass.ts";

export type RecoverAgentCancelsDeps = SettlePassDeps & {
  readonly history: PayoutHistory;
  readonly statusReader: ScheduleStatusReader;
};

// Deletes the schedule if that never landed. A schedule that ran on its own already refunded the
// buyer, so the escrow ends refunded_late and no second refund is sent. The mirror is read first,
// like recoverPayouts does: recovery runs after expiry, when Hedera has purged the schedule and a
// second delete can no longer tell deleted from executed.
const ensureDeleted = async (deps: RecoverAgentCancelsDeps, e: Escrow): Promise<Escrow | null> => {
  if (e.txs.cancel || e.scheduleId === null) return e;
  const s = (await deps.statusReader.statuses([e.scheduleId])).get(e.scheduleId);
  if (s?.executedAt) {
    await deps.store.save(transition(e, "refunded_late"), e.version);
    return null;
  }
  if (s?.deleted) return e;
  const result = await deleteSchedule(deps, e, e.scheduleId);
  if (result.result === "already_executed") {
    await deps.store.save(transition(e, "refunded_late"), e.version);
    return null;
  }
  const deleted = amend(e, { txs: { ...e.txs, cancel: result.txId } });
  await deps.store.save(deleted, e.version);
  return deleted;
};

const recover = async (deps: RecoverAgentCancelsDeps, stuck: Escrow): Promise<boolean> => {
  const e = await ensureDeleted(deps, stuck);
  if (!e) return true;
  const last = e.payoutTriedAt?.getTime() ?? 0;
  const sent = await deps.history.sentWithMemo({
    memo: agentCancelMemo(e.paymentId),
    to: e.buyer,
    amount: e.price,
    from: e.createdAt,
    until: new Date(last + RECOVER_AFTER_SEC * 1000),
  });
  const claimed = await claimAttempt(deps.store, e, deps.clock.now());
  if (!claimed) return false;
  const done = await finishAgentCancel(deps, claimed, sent);
  // A crash this early may also have lost the check log entry; the retry step writes it.
  if (!done.txs.log) await deps.store.save(amend(done, { logPending: true }), done.version);
  return true;
};

// Finishes escrows the agent cancelled whose refund never went out: a function that stopped
// between deleting the schedule and refunding, or a refund that failed.
export const recoverAgentCancels = async (
  deps: RecoverAgentCancelsDeps,
  limit = 50,
): Promise<number> => {
  const now = deps.clock.now();
  const stuck = (await deps.store.listByState(["agent_cancelling"], limit)).filter((e) =>
    waited(e.payoutTriedAt, now),
  );
  let done = 0;
  // Sequential on purpose: each recovery sends a Hedera transaction, and a few stuck escrows at most.
  for (const e of stuck) {
    try {
      if (await recover(deps, e)) done++;
    } catch (err) {
      console.warn(`agent cancel recovery failed for ${e.paymentId}: ${safeErrorText(err)}`);
    }
  }
  return done;
};
