import { type AccountId, type Money, type PaymentId, tinybar } from "@epitropos/shared-kernel";

// Every kind of ledger row; the store's CHECK constraint is kept to this list by a test.
export const LEDGER_KINDS = ["fee_income", "refund", "payout", "cost", "inference_cost"] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export type LedgerEntry = {
  readonly paymentId: PaymentId;
  readonly at: Date;
  readonly payer: AccountId;
  readonly kind: LedgerKind;
  readonly amount: Money;
  readonly txId: string;
};

// A ledger row as a page lists it, with whether its escrow already has its Bitcoin receipt.
export type LedgerRow = LedgerEntry & { readonly receipted: boolean };

export type LedgerTotals = {
  readonly allIncome: Money;
  readonly outsideIncome: Money;
  // Hedera fees only; inference is its own line.
  readonly costs: Money;
  readonly inferenceCosts: Money;
  // A result, not a balance, so it may be below zero.
  readonly net: Money;
  readonly outsidePayers: readonly string[];
};

// Income and costs, Hedera fees and inference alike, share one unit (HBAR) so the agent can pay its fees from its income.
export const totals = (
  rows: readonly LedgerEntry[],
  builders: ReadonlySet<string>,
): LedgerTotals => {
  let all = 0n;
  let outside = 0n;
  let costs = 0n;
  let inference = 0n;
  const outsidePayers = new Set<string>();
  for (const r of rows) {
    if (r.amount.asset !== "HBAR") throw new TypeError("ledger rows must be HBAR");
    if (r.kind === "cost") {
      costs += r.amount.minor;
    } else if (r.kind === "inference_cost") {
      inference += r.amount.minor;
    } else if (r.kind === "fee_income") {
      all += r.amount.minor;
      if (!builders.has(r.payer)) {
        outside += r.amount.minor;
        outsidePayers.add(r.payer);
      }
    }
  }
  return {
    allIncome: tinybar(all),
    outsideIncome: tinybar(outside),
    costs: tinybar(costs),
    inferenceCosts: tinybar(inference),
    net: { minor: all - costs - inference, asset: "HBAR" },
    outsidePayers: [...outsidePayers],
  };
};
