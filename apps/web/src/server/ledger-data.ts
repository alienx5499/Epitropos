import {
  type AccountFunders,
  countOutsidePayers,
  type EscrowStore,
  type LedgerPage,
  listLedger,
  listLedgerPage,
  type PageSize,
} from "@epitropos/escrow";
import { TtlCache } from "@epitropos/escrow/infrastructure";
import { app } from "./composition-root.ts";
import { cursorKey, pageKey } from "./ledger-keys.ts";

export const LEDGER_TTL_MS = 15_000;
// 6 sizes times a few pages each; the oldest entry goes first, so memory stays bounded.
const MAX_ENTRIES = 50;

type Env = {
  store: EscrowStore;
  builders: ReadonlySet<string>;
  mirror: AccountFunders & { exchangeRate(): Promise<{ cents: bigint; hbars: bigint }> };
};

// Public books only, so one copy per warm function is safe to share between visitors. Not Next's
// unstable_cache: the totals hold bigint amounts, which its JSON round trip cannot carry. Each
// entry is loaded as one unit (rows, totals, rate, payers), so no key borrows a part of another.
export const createLedgerData = (env: () => Env, now?: () => number) => {
  const loadPage = async (page: number, size: PageSize) => {
    const { store, builders, mirror } = env();
    const [view, rate] = await Promise.all([
      listLedgerPage({ store, builders }, page, size),
      mirror.exchangeRate(),
    ]);
    const payers = await countOutsidePayers({ funders: mirror }, view.totals.outsidePayers);
    return { view, rate, payers };
  };
  const pages = new TtlCache<string, Awaited<ReturnType<typeof loadPage>>>({
    ttlMs: LEDGER_TTL_MS,
    max: MAX_ENTRIES,
    now,
  });
  const cursors = new TtlCache<string, LedgerPage>({
    ttlMs: LEDGER_TTL_MS,
    max: MAX_ENTRIES,
    now,
  });

  return {
    byPage: (page: number, size: PageSize) =>
      pages.remember(pageKey(page, size), () => loadPage(page, size)),
    byCursor: (cursor: string | null, size: PageSize) =>
      cursors.remember(cursorKey(cursor, size), () => {
        const { store, builders } = env();
        return listLedger({ store, builders }, cursor, size);
      }),
  };
};

const data = createLedgerData(() => {
  const { deps, builders, mirror } = app();
  return { store: deps.store, builders, mirror };
});

export const ledgerByPage = data.byPage;
export const ledgerByCursor = data.byCursor;
