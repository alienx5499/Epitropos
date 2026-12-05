import type { PaymentId } from "@epitropos/shared-kernel";
import type { Escrow } from "../domain/escrow.ts";
import { StaleWrite, UnknownEscrow } from "./errors.ts";
import type { EscrowStore } from "./ports.ts";

// Saves `next`; if another request moved the escrow first, returns null so the caller stops.
export const claim = async (
  store: EscrowStore,
  next: Escrow,
  from: Escrow,
): Promise<Escrow | null> => {
  try {
    await store.save(next, from.version);
    return next;
  } catch (e) {
    if (e instanceof StaleWrite) return null;
    throw e;
  }
};

export const reread = async (store: EscrowStore, id: PaymentId): Promise<Escrow> => {
  const e = await store.get(id);
  if (!e) throw new UnknownEscrow(id);
  return e;
};
