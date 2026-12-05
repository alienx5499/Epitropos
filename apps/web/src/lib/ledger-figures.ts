import { formatHbarRounded, hashscanTx } from "@epitropos/shared-kernel";

// What /api/ledger returns: tinybars as strings so no amount passes through a float.
export type LedgerJson = {
  rows: {
    paymentId: string;
    at: string;
    payer: string;
    kind: string;
    tinybars: string;
    txId: string;
  }[];
  totals: {
    allIncome: string;
    outsideIncome: string;
    costs: string;
    inferenceCosts: string;
    net: string;
  };
};

// Rounded to four places so the strip figures line up; the API keeps exact tinybars.
export const signedHbar = (minor: string): string => formatHbarRounded(BigInt(minor));

export type LedgerFigures = {
  totals: { label: string; hbar: string }[];
  latest: { key: string; time: string; kind: string; hbar: string; href: string }[];
};

// The five totals and the newest entries, as text for the home page strip.
export const ledgerFigures = (json: LedgerJson, latest = 3): LedgerFigures => ({
  totals: [
    { label: "Outside income", hbar: signedHbar(json.totals.outsideIncome) },
    { label: "All income", hbar: signedHbar(json.totals.allIncome) },
    { label: "Hedera fees paid", hbar: signedHbar(json.totals.costs) },
    { label: "Inference paid", hbar: signedHbar(json.totals.inferenceCosts) },
    { label: "Net", hbar: signedHbar(json.totals.net) },
  ],
  latest: json.rows.slice(0, latest).map((r) => ({
    key: `${r.paymentId}|${r.kind}`,
    // Short enough to keep one entry on one line on a phone; the ledger page has the full time.
    time: `${r.at.slice(5, 10)} ${r.at.slice(11, 16)} UTC`,
    kind: r.kind.replace("_", " "),
    hbar: signedHbar(r.tinybars),
    href: hashscanTx(r.txId),
  })),
});
