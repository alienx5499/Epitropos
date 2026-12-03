import type { LedgerEntry, LedgerTotals } from "../domain/ledger.ts";
import type { EscrowStore } from "./ports.ts";

export const LEDGER_PAGE = 50;

export type LedgerPage = {
  readonly rows: readonly LedgerEntry[];
  readonly next: string | null;
  readonly totals: LedgerTotals;
};

export const listLedger = async (
  deps: { readonly store: EscrowStore; readonly builders: ReadonlySet<string> },
  cursor: string | null,
): Promise<LedgerPage> => {
  const [page, sums] = await Promise.all([
    deps.store.ledgerPage(cursor, LEDGER_PAGE),
    deps.store.ledgerTotals(deps.builders),
  ]);
  return { rows: page.rows, next: page.next, totals: sums };
};
