import type { PaymentId } from "@epitropos/shared-kernel";
import { amend, type Escrow, transition } from "../domain/escrow.ts";
import { reportVerdict } from "./reputation-writer.ts";
import type { SettlePassDeps } from "./settle-pass.ts";
import { claim, deleteSchedule, reread } from "./settle-pass.ts";

export const agentCancelMemo = (id: PaymentId) => `epitropos:cancelled-by-agent:${id}`;

// Sends the buyer's money back and closes the escrow. `sent` is a refund Hedera already ran for
// this escrow; it is booked instead of sent again.
export const finishAgentCancel = async (
  deps: SettlePassDeps,
  e: Escrow,
  sent: string | null = null,
): Promise<Escrow> => {
  const refund =
    sent !== null
      ? { txId: sent }
      : await deps.payouts.pay({
          to: e.buyer,
          amount: e.price,
          memo: agentCancelMemo(e.paymentId),
        });
  const done = transition(e, "cancelled_by_agent", { txs: { ...e.txs, refund: refund.txId } });
  // Sequential on purpose: the refund is booked only after the version check let this run own it.
  await deps.store.save(done, e.version);
  const at = deps.clock.now();
  await deps.store.appendLedger({
    paymentId: e.paymentId,
    at,
    payer: e.buyer,
    kind: "refund",
    amount: e.price,
    txId: refund.txId,
  });
  await reportVerdict(deps.reputation, done, at);
  return done;
};

// The move into agent_cancelling is the claim and doubles as the first payout attempt time that
// recovery waits on. Order is fixed: the schedule is deleted before the refund is sent, so the
// buyer can never be refunded twice.
export const cancelByAgent = async (deps: SettlePassDeps, e: Escrow): Promise<Escrow> => {
  const scheduleId = e.scheduleId;
  if (scheduleId === null) return e;
  const claimed = await claim(
    deps.store,
    transition(e, "agent_cancelling", { payoutTriedAt: deps.clock.now() }),
    e,
  );
  if (!claimed) return reread(deps.store, e.paymentId);

  const result = await deleteSchedule(deps, e, scheduleId);
  if (result.result === "already_executed") {
    const late = transition(claimed, "refunded_late");
    await deps.store.save(late, claimed.version);
    return late;
  }
  const deleted = amend(claimed, { txs: { ...claimed.txs, cancel: result.txId } });
  await deps.store.save(deleted, claimed.version);
  return finishAgentCancel(deps, deleted);
};
