import type { PaymentId } from "@epitropos/shared-kernel";
import type { Verdict } from "../domain/check.ts";
import { type Escrow, type EscrowState, FINAL_STATES, type TxKind } from "../domain/escrow.ts";
import type { EscrowStore } from "./ports.ts";
import { RECEIPT_ONCHAIN } from "./record-receipts.ts";

// The Bitcoin Signet receipt of a final outcome. A null tx means it was found already on chain.
export type ReceiptView =
  | { readonly status: "pending" }
  | { readonly status: "written"; readonly tx: string | null; readonly contract: string };

// Plain JSON for the web: bigint money as strings, dates as ISO text.
export type EscrowView = {
  readonly paymentId: string;
  readonly state: EscrowState;
  readonly final: boolean;
  readonly buyer: string;
  readonly seller: string;
  readonly price: string;
  readonly asset: string;
  readonly scheduleId: string | null;
  readonly expiresAt: string | null;
  readonly verdict: Verdict | null;
  // What the AI judge said about a passing answer; null when it was never asked.
  readonly decision: {
    readonly verdict: "trust" | "cancel";
    readonly reason: string;
    readonly model: string;
  } | null;
  readonly txs: Readonly<Partial<Record<TxKind, string>>>;
  readonly logPending: boolean;
  // Null when receipts are off or the escrow will never get one.
  readonly receipt: ReceiptView | null;
  readonly createdAt: string;
};

const receiptView = (e: Escrow, contract: string | null): ReceiptView | null => {
  const tx = e.txs.receipt;
  if (!contract) return null;
  if (tx) return { status: "written", tx: tx === RECEIPT_ONCHAIN ? null : tx, contract };
  return FINAL_STATES.includes(e.state) && e.verdict ? { status: "pending" } : null;
};

// receiptContract is the receipts contract address, or null when receipts are off.
export const toView = (e: Escrow, receiptContract: string | null = null): EscrowView => ({
  paymentId: e.paymentId,
  state: e.state,
  final: FINAL_STATES.includes(e.state),
  buyer: e.buyer,
  seller: e.seller,
  price: e.price.minor.toString(),
  asset: e.price.asset === "HBAR" ? "HBAR" : e.price.asset.hts,
  scheduleId: e.scheduleId,
  expiresAt: e.expiresAt?.toISOString() ?? null,
  verdict: e.verdict,
  decision: e.decision
    ? { verdict: e.decision.verdict, reason: e.decision.reason, model: e.decision.model }
    : null,
  txs: e.txs,
  logPending: e.logPending,
  receipt: receiptView(e, receiptContract),
  createdAt: e.createdAt.toISOString(),
});

export const getEscrow = async (
  deps: { readonly store: EscrowStore; readonly receiptContract?: string | null },
  id: PaymentId,
): Promise<EscrowView | null> => {
  const e = await deps.store.get(id);
  return e ? toView(e, deps.receiptContract ?? null) : null;
};
