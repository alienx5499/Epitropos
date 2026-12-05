import type { LedgerRow, LedgerTotals } from "../domain/ledger.ts";
import { DEFAULT_PAGE_SIZE, type PageSize } from "./ledger-nav.ts";
import { lastPage } from "./ledger-pages.ts";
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

// The website's page by number. The row count comes first so a page past the end lands on the last
// one; the page asked for is already capped by parsePageNumber, so the offset stays small.
export type LedgerPageAt = {
  readonly rows: readonly LedgerRow[];
  readonly totals: LedgerTotals;
  readonly page: number;
  readonly pages: number;
  readonly size: PageSize;
};

export const listLedgerPage = async (
  deps: { readonly store: EscrowStore; readonly builders: ReadonlySet<string> },
  wanted: number,
  size: PageSize = LEDGER_PAGE,
): Promise<LedgerPageAt> => {
  const [count, totals] = await Promise.all([
    deps.store.ledgerCount(),
    deps.store.ledgerTotals(deps.builders),
  ]);
  const pages = lastPage(count, size);
  const page = Math.min(wanted, pages);
  const rows = await deps.store.ledgerRowsAt((page - 1) * size, size);
  return { rows, totals, page, pages, size };
};
