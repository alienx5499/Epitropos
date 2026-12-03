import type { LedgerPage } from "@epitropos/escrow";

// Plain JSON for the ledger: tinybars as strings so no amount passes through a float.
export const ledgerJson = (page: LedgerPage) => ({
  rows: page.rows.map((r) => ({
    paymentId: r.paymentId,
    at: r.at.toISOString(),
    payer: r.payer,
    kind: r.kind,
    tinybars: r.amount.minor.toString(),
    txId: r.txId,
  })),
  next: page.next,
  totals: {
    allIncome: page.totals.allIncome.minor.toString(),
    outsideIncome: page.totals.outsideIncome.minor.toString(),
    costs: page.totals.costs.minor.toString(),
    net: page.totals.net.minor.toString(),
    outsidePayers: page.totals.outsidePayers,
  },
});
