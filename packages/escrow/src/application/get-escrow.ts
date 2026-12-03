import type { PaymentId } from "@epitropos/shared-kernel";
import type { Verdict } from "../domain/check.ts";
import { type Escrow, type EscrowState, FINAL_STATES, type TxKind } from "../domain/escrow.ts";
import type { EscrowStore } from "./ports.ts";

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
  readonly txs: Readonly<Partial<Record<TxKind, string>>>;
  readonly logPending: boolean;
  readonly createdAt: string;
};

export const toView = (e: Escrow): EscrowView => ({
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
  txs: e.txs,
  logPending: e.logPending,
  createdAt: e.createdAt.toISOString(),
});

export const getEscrow = async (
  deps: { readonly store: EscrowStore },
  id: PaymentId,
): Promise<EscrowView | null> => {
  const e = await deps.store.get(id);
  return e ? toView(e) : null;
};
