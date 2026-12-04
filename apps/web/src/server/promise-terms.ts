import type { SellerPromise } from "@epitropos/escrow";
import { formatHbar, type Money } from "@epitropos/shared-kernel";

export const priceText = (m: Money) =>
  m.asset === "HBAR" ? `${formatHbar(m)} HBAR` : `${m.minor} units of token ${m.asset.hts}`;

const list = (xs: readonly string[]) =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;

// The promise a seller published in ENS, in plain words, so the page shows the live record.
export const promiseTerms = (p: SellerPromise): [string, string][] => [
  ["Price", `${priceText(p.price)} per call, paid into escrow`],
  ["Fields", `The answer must carry ${list(p.fields)}`],
  [
    "Fresh",
    p.freshField === null
      ? "No freshness stamp promised"
      : `${p.freshField} no older than ${p.maxAgeSec} seconds`,
  ],
  ["Fast", `Answer within ${p.maxLatencyMs / 1000} seconds`],
  ["Refund", `Scheduled for ${p.refundAfterSec} seconds after payment`],
  ["Paid to", `${p.payTo} on Hedera testnet`],
];
