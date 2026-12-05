import type { LedgerRow, LedgerTotals } from "../domain/ledger.ts";
import { DEFAULT_PAGE_SIZE, type PageSize } from "./ledger-nav.ts";
import type { EscrowStore } from "./ports.ts";

export const LEDGER_PAGE = DEFAULT_PAGE_SIZE;

export type LedgerPage = {
  readonly rows: readonly LedgerRow[];
  readonly next: string | null;
  readonly totals: LedgerTotals;
};

export const listLedger = async (
  deps: { readonly store: EscrowStore; readonly builders: ReadonlySet<string> },
  cursor: string | null,
  size: PageSize = LEDGER_PAGE,
): Promise<LedgerPage> => {
  const [page, sums] = await Promise.all([
    deps.store.ledgerPage(cursor, size),
    deps.store.ledgerTotals(deps.builders),
  ]);
  return { rows: page.rows, next: page.next, totals: sums };
};
