import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import type { EscrowStore } from "../../src/application/ports.ts";
import { type Escrow, type EscrowState, newEscrow } from "../../src/domain/escrow.ts";

export const t0 = new Date("2026-12-05T09:00:00Z");
export const buyer = parseAccountId("0.0.9001");
export const pid = (n: number) => parsePaymentId(`0.0.123@1796210730.${n}`);

// An escrow already in `state`, stored, with a clock that expires 180 s after t0.
export const stored = async (
  store: EscrowStore,
  n: number,
  state: EscrowState,
  patch: Partial<Escrow> = {},
): Promise<Escrow> => {
  const base = newEscrow(
    { paymentId: pid(n), payer: buyer, amount: tinybar(500_000_000n) },
    "rates.epitropos.eth",
    t0,
  );
  const e: Escrow = {
    ...base,
    state,
    scheduleId: `0.0.${5000 + n}`,
    expiresAt: new Date(t0.getTime() + 180_000),
    txs: { payment: `0.0.123@1796210730.${n}`, schedule: `0.0.1@9.${n}` },
    ...patch,
  };
  await store.insertIfAbsent(e);
  return e;
};
