import { RECEIPT_ONCHAIN } from "@epitropos/escrow";
import type { ReceiptReader } from "@epitropos/escrow/infrastructure";
import {
  parsePaymentId,
  safeErrorText,
  tachiscanContract,
  tachiscanTx,
} from "@epitropos/shared-kernel";
import { NO_STORE, receiptCache } from "./cache-headers.ts";

export type VerifyDeps = {
  // Null when TACHI_RECEIPTS_ADDRESS is unset.
  readonly contract: string | null;
  readonly reader: ReceiptReader;
  // The tx the escrow stored for its receipt; null when unknown or found already on chain.
  readonly receiptTx: (paymentId: ReturnType<typeof parsePaymentId>) => Promise<string | null>;
};

export const UNAVAILABLE = "Receipt verification is not configured on this deployment.";

// Errors are never cached: a receipt that is missing now may be written a minute later.
const json = (body: unknown, status = 200, cache = NO_STORE) =>
  Response.json(body, { status, headers: { "Cache-Control": cache } });

// Public and read-only: it reads the contract and the escrow record, and holds no key.
export const verifyReceipt = async (deps: VerifyDeps, rawId: string): Promise<Response> => {
  if (!deps.contract) return json({ error: UNAVAILABLE }, 503);
  let paymentId: ReturnType<typeof parsePaymentId>;
  try {
    paymentId = parsePaymentId(decodeURIComponent(rawId));
  } catch {
    return json({ error: "bad_id" }, 400);
  }
  let found: Awaited<ReturnType<ReceiptReader["read"]>>;
  try {
    found = await deps.reader.read(paymentId);
  } catch (err) {
    return json({ error: "chain_unreachable", detail: safeErrorText(err) }, 502);
  }
  if (!found) return json({ error: "no_receipt" }, 404);
  const stored = await deps.receiptTx(paymentId);
  const tx = stored && stored !== RECEIPT_ONCHAIN ? stored : null;
  const anchor = tx ? await deps.reader.anchor(tx) : null;
  return json(
    {
      escrowId: paymentId,
      verdict: found.verdict,
      decisionHash: found.decisionHash,
      digest: found.digest,
      tx: tx ? tachiscanTx(tx) : null,
      contract: tachiscanContract(deps.contract),
      ...(anchor ? { btcHeight: anchor.btcHeight, btcTimestamp: anchor.btcTimestamp } : {}),
    },
    200,
    receiptCache({ anchored: Boolean(anchor) }),
  );
};
