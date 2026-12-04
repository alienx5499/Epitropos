import type { Money, PaymentId } from "@epitropos/shared-kernel";
import type { FailReason } from "./check.ts";
import { decisionHash } from "./decision.ts";
import { type Escrow, type EscrowState, FINAL_STATES } from "./escrow.ts";

// What an escrow's final outcome says, written once per payment to an outside ledger.
export type VerdictReceipt = {
  readonly paymentId: PaymentId;
  readonly verdict: "pass" | "fail" | "cancelled_by_agent";
  // 0x-prefixed sha256 of the AI decision behind the verdict; absent when none was made.
  readonly decisionHash?: string;
  readonly reasons: readonly FailReason[];
  readonly outcome: EscrowState;
  readonly price: Money;
  readonly logTx: string;
  readonly settleTx: string;
};

// The receipt states what happened to the money, so it waits until the payout or refund is booked.
export const receiptOf = (e: Escrow): VerdictReceipt | null => {
  const settleTx = e.state === "paid_out" ? e.txs.payout : e.txs.refund;
  if (!FINAL_STATES.includes(e.state) || !e.verdict || !e.txs.log || e.txs.receipt || !settleTx) {
    return null;
  }
  // The promise check may pass while the agent still pulls the money back; the receipt says so.
  const verdict = e.state === "cancelled_by_agent" ? "cancelled_by_agent" : e.verdict.kind;
  return {
    paymentId: e.paymentId,
    verdict,
    ...(e.decision ? { decisionHash: decisionHash(e.decision) } : {}),
    reasons: e.verdict.kind === "fail" ? e.verdict.reasons : [],
    outcome: e.state,
    price: e.price,
    logTx: e.txs.log,
    settleTx,
  };
};

export const owesReceipt = (e: Escrow): boolean => receiptOf(e) !== null;
