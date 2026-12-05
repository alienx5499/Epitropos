import { countOutsidePayers, type LedgerPos, listLedger } from "@epitropos/escrow";
import { TtlCache } from "@epitropos/escrow/infrastructure";
import { app } from "./composition-root.ts";

const LEDGER_TTL_MS = 15_000;

// Public books only, so one copy per warm function is safe to share between visitors. Not Next's
// unstable_cache: the totals hold bigint amounts, which its JSON round trip cannot carry.
const load = async (cursor: string | null) => {
  const { deps, builders, mirror } = app();
  const [page, rate] = await Promise.all([
    listLedger({ store: deps.store, builders }, cursor),
    mirror.exchangeRate(),
  ]);
  const payers = await countOutsidePayers({ funders: mirror }, page.totals.outsidePayers);
  return { page, rate, payers };
};

type Snapshot = Awaited<ReturnType<typeof load>>;
const cache = new TtlCache<string, Snapshot>({ ttlMs: LEDGER_TTL_MS, max: 50 });

// Keyed by cursor alone: the back stack only changes the links, not the rows.
export const ledgerData = (pos: LedgerPos): Promise<Snapshot> =>
  cache.remember(pos.cursor ?? "", () => load(pos.cursor));
