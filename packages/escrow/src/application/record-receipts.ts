import { safeErrorText } from "@epitropos/shared-kernel";
import { amend, type Escrow } from "../domain/escrow.ts";
import { receiptOf, type VerdictReceipt } from "../domain/receipt.ts";
import { StaleWrite } from "./errors.ts";
import type { EscrowStore, ReceiptLedger } from "./ports.ts";

export type RecordReceiptsDeps = {
  readonly store: EscrowStore;
  readonly receiptLedger: ReceiptLedger;
};

// Stored when the chain already held the receipt, so the tx that wrote it is not known here.
export const RECEIPT_ONCHAIN = "onchain";

const saveReceipt = async (store: EscrowStore, e: Escrow, receipt: string): Promise<boolean> => {
  const fresh = (await store.get(e.paymentId)) ?? e;
  if (fresh.txs.receipt) return false;
  try {
    await store.save(amend(fresh, { txs: { ...fresh.txs, receipt } }), fresh.version);
    return true;
  } catch (err) {
    // The next run sees it again and the ledger skips the duplicate.
    if (err instanceof StaleWrite) return false;
    throw err;
  }
};

// Writes one batch of receipts for escrows whose outcome is final. Best effort: a failed write
// leaves them owed for the next run and never touches the escrow outcome.
export const recordReceipts = async (deps: RecordReceiptsDeps, limit = 10): Promise<number> => {
  const owed = await deps.store.listUnreceipted(limit);
  const receipts = owed.map(receiptOf).filter((r): r is VerdictReceipt => r !== null);
  if (receipts.length === 0) return 0;
  let written: Map<string, string | null>;
  try {
    written = await deps.receiptLedger.record(receipts);
  } catch (err) {
    console.warn(
      `receipts failed for ${receipts.length} escrows, still pending: ${safeErrorText(err)}`,
    );
    return 0;
  }
  // Each escrow saves its own row, version checked, so the saves can run side by side.
  const saves = owed.flatMap((e) => {
    const hash = written.get(e.paymentId);
    return hash === undefined ? [] : [saveReceipt(deps.store, e, hash ?? RECEIPT_ONCHAIN)];
  });
  return (await Promise.all(saves)).filter(Boolean).length;
};
