import type { Escrow } from "../domain/escrow.ts";
import type { EscrowStore } from "./ports.ts";

// Books a refund: the buyer gets the full price back and Epitropos keeps nothing, since the fee is
// the seller's commission on a pass. The ledger key is (payment, kind), so a retry books once.
export const bookRefund = (
  store: Pick<EscrowStore, "appendLedger">,
  e: Escrow,
  at: Date,
  txId: string,
): Promise<void> =>
  store.appendLedger({
    paymentId: e.paymentId,
    at,
    payer: e.buyer,
    kind: "refund",
    amount: e.price,
    txId,
  });
