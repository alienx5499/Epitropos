import type { AccountId, Clock, PaymentId } from "@epitropos/shared-kernel";
import { type Escrow, transition } from "../domain/escrow.ts";
import { splitPayment } from "../domain/fee.ts";
import type { EscrowStore, Payouts } from "./ports.ts";
import { type ReputationWriter, reportVerdict } from "./reputation-writer.ts";

export const payoutMemo = (id: PaymentId) => `epitropos:payout:${id}`;

type PayoutDeps = {
  readonly store: EscrowStore;
  readonly payouts: Payouts;
  readonly clock: Clock;
  readonly reputation?: ReputationWriter;
};

// Pays the seller share of an escrow whose refund schedule is gone and books fee and payout.
// `sent` is a payout Hedera already ran for this escrow; it is booked instead of sent again.
export const finishPayout = async (
  deps: PayoutDeps,
  e: Escrow,
  payTo: AccountId,
  sent: string | null = null,
): Promise<Escrow> => {
  const { fee, seller } = splitPayment(e.price);
  // A price at or under the fee floor leaves the seller nothing to send.
  const payout =
    seller.minor <= 0n
      ? null
      : sent !== null
        ? { txId: sent }
        : await deps.payouts.pay({ to: payTo, amount: seller, memo: payoutMemo(e.paymentId) });
  const paid = transition(e, "paid_out", {
    txs: payout ? { ...e.txs, payout: payout.txId } : e.txs,
  });
  await deps.store.save(paid, e.version);

  const at = deps.clock.now();
  const txId = payout?.txId ?? e.txs.cancel ?? e.paymentId;
  await deps.store.appendLedger({
    paymentId: e.paymentId,
    at,
    payer: e.buyer,
    kind: "fee_income",
    amount: fee,
    txId,
  });
  if (payout) {
    await deps.store.appendLedger({
      paymentId: e.paymentId,
      at,
      payer: e.buyer,
      kind: "payout",
      amount: seller,
      txId,
    });
  }
  await reportVerdict(deps.reputation, paid, at);
  return paid;
};
