import type { Escrow } from "../domain/escrow.ts";
import { refundShare } from "../domain/fee.ts";
import type { EscrowStore } from "./ports.ts";

// Books a refund that came from the check: the fee Epitropos kept, then what went back to the
// buyer. The ledger key is (payment, kind), so a retry books neither twice.
export const bookCheckRefund = async (
  store: Pick<EscrowStore, "appendLedger">,
  e: Escrow,
  at: Date,
  txId: string,
): Promise<void> => {
  const { fee, buyer } = refundShare(e.price);
  await store.appendLedger({
    paymentId: e.paymentId,
    at,
    payer: e.buyer,
    kind: "fee_income",
    amount: fee,
    txId,
  });
  await store.appendLedger({
    paymentId: e.paymentId,
    at,
    payer: e.buyer,
    kind: "refund",
    amount: buyer,
    txId,
  });
};
