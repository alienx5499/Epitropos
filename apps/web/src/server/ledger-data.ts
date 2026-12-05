import { countOutsidePayers, type LedgerPos, listLedger } from "@epitropos/escrow";
import { TtlCache } from "@epitropos/escrow/infrastructure";
import { app } from "./composition-root.ts";
import { ledgerCacheKey } from "./ledger-view.ts";

const LEDGER_TTL_MS = 15_000;

// Public books only, so one copy per warm function is safe to share between visitors. Not Next's
// unstable_cache: the totals hold bigint amounts, which its JSON round trip cannot carry.
const load = async (pos: LedgerPos) => {
  const { deps, builders, mirror } = app();
  const [page, rate] = await Promise.all([
    listLedger({ store: deps.store, builders }, pos.cursor, pos.size),
    mirror.exchangeRate(),
  ]);
  const payers = await countOutsidePayers({ funders: mirror }, page.totals.outsidePayers);
  return { page, rate, payers };
};

type Snapshot = Awaited<ReturnType<typeof load>>;
const cache = new TtlCache<string, Snapshot>({ ttlMs: LEDGER_TTL_MS, max: 50 });

export const ledgerData = (pos: LedgerPos): Promise<Snapshot> =>
  cache.remember(ledgerCacheKey(pos), () => load(pos));
