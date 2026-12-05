import {
  FIRST_PAGE,
  type LedgerPage,
  type LedgerPageAt,
  type LedgerPos,
  ledgerNav,
  ledgerQuery,
  PAGE_SIZES,
  type PageSize,
  pageNav,
  pageQuery,
} from "@epitropos/escrow";
import {
  formatHbar,
  formatHbarRounded,
  formatSignedHbar,
  formatUsdPerHbar,
  hashscanTx,
  tinybar,
  usdOfTinybars,
} from "@epitropos/shared-kernel";

// Plain JSON for the ledger: tinybars as strings so no amount passes through a float.
// prevCursor is null on the first two pages: page 2 goes back to the first page, which has no
// cursor. The ready-made queries say exactly where to go ("" is the first page, null is nowhere).
export const ledgerJson = (page: LedgerPage, pos: LedgerPos = FIRST_PAGE) => {
  const nav = ledgerNav(pos, page.next);
  return {
    page: nav.page,
    nextCursor: nav.older?.cursor ?? null,
    prevCursor: nav.newer?.cursor ?? null,
    nextQuery: nav.older ? ledgerQuery(nav.older) : null,
    prevQuery: nav.newer ? ledgerQuery(nav.newer) : null,
    ...ledgerBody(page),
  };
};

const ledgerBody = (page: LedgerPage) => ({
  rows: page.rows.map((r) => ({
    paymentId: r.paymentId,
    at: r.at.toISOString(),
    payer: r.payer,
    kind: r.kind,
    tinybars: r.amount.minor.toString(),
    txId: r.txId,
  })),
  totals: {
    allIncome: page.totals.allIncome.minor.toString(),
    outsideIncome: page.totals.outsideIncome.minor.toString(),
    costs: page.totals.costs.minor.toString(),
    inferenceCosts: page.totals.inferenceCosts.minor.toString(),
    net: page.totals.net.minor.toString(),
    outsidePayers: page.totals.outsidePayers,
  },
});

// hbar is rounded for display; exact keeps every tinybar for the hover title.
type Amount = { hbar: string; exact: string; usd: string };
export type LedgerViewModel = {
  readonly rows: readonly {
    key: string;
    at: string;
    kind: string;
    payer: string;
    hbar: string;
    exact: string;
    txId: string;
    txHref: string;
    // The Bitcoin receipt check, for rows that settle an escrow with a receipt; null otherwise.
    verifyHref: string | null;
  }[];
  readonly page: number;
  readonly pages: number;
  readonly olderHref: string | null;
  readonly newerHref: string | null;
  // The rows-per-page choices; each link starts again at the first page.
  readonly sizes: readonly { size: PageSize; href: string; current: boolean }[];
  readonly totals: {
    allIncome: Amount;
    outsideIncome: Amount;
    costs: Amount;
    inferenceCosts: Amount;
    net: Amount;
  };
  readonly outsidePayers: readonly string[];
  readonly hbarUsd: string;
};

const SETTLES: readonly string[] = ["fee_income", "payout", "refund"];

export const ledgerViewModel = (
  page: LedgerPageAt,
  rate: { cents: bigint; hbars: bigint },
  receipts = false,
): LedgerViewModel => {
  const nav = pageNav(page.page, page.pages);
  const href = (n: number, size: PageSize) => {
    const q = pageQuery(n, size);
    return q ? `/ledger?${q}` : "/ledger";
  };
  const size = page.size;
  const amount = (minor: bigint): Amount => ({
    hbar: formatHbarRounded(minor),
    exact: formatSignedHbar(minor),
    usd: usdOfTinybars(minor, rate.cents, rate.hbars),
  });
  const t = page.totals;
  return {
    rows: page.rows.map((r) => ({
      key: `${r.paymentId}|${r.kind}`,
      at: r.at.toISOString().replace("T", " ").slice(0, 19),
      kind: r.kind.replace("_", " "),
      payer: r.payer,
      hbar: formatHbarRounded(r.amount.minor),
      exact: formatHbar(r.amount),
      txId: r.txId,
      txHref: hashscanTx(r.txId),
      verifyHref:
        receipts && r.receipted && SETTLES.includes(r.kind)
          ? `/api/receipt/${encodeURIComponent(r.paymentId)}`
          : null,
    })),
    page: page.page,
    pages: page.pages,
    olderHref: nav.older ? href(nav.older, size) : null,
    newerHref: nav.newer ? href(nav.newer, size) : null,
    // A new size starts again at page 1, since the old page number counted rows of another size.
    sizes: PAGE_SIZES.map((s) => ({ size: s, href: href(1, s), current: s === size })),
    totals: {
      allIncome: amount(t.allIncome.minor),
      outsideIncome: amount(t.outsideIncome.minor),
      costs: amount(t.costs.minor),
      inferenceCosts: amount(t.inferenceCosts.minor),
      net: amount(t.net.minor),
    },
    outsidePayers: t.outsidePayers,
    hbarUsd: formatUsdPerHbar(rate.cents, rate.hbars),
  };
};
