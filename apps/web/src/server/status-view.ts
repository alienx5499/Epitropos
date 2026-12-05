import type { DriftKind, DriftReport, HealStep } from "@epitropos/escrow";
import { formatHbar, hashscanSchedule, hashscanTx, tinybar } from "@epitropos/shared-kernel";

export const timeAgo = (at: Date, now: Date): string => {
  const sec = Math.max(0, Math.round((now.getTime() - at.getTime()) / 1000));
  if (sec < 60) return "just now";
  if (sec < 3600) return `${Math.floor(sec / 60)} min ago`;
  if (sec < 86_400) return `${Math.floor(sec / 3600)} h ago`;
  const days = Math.floor(sec / 86_400);
  return `${days} day${days === 1 ? "" : "s"} ago`;
};

const KIND: Record<DriftKind, string> = {
  unmatched_payment: "Payment without a row",
  schedule_mismatch: "Schedule out of step",
  tx_missing: "Transaction not on chain",
  tx_failed: "Transaction failed",
  stuck: "Stuck escrow",
};

const STEP: Record<HealStep, string> = {
  opens: "Refund clocks started or opens refunded",
  refunds: "Refunds booked",
  payouts: "Seller payouts finished",
  agent_cancels: "Agent cancels finished",
};

const plural = (n: number) => `${n} difference${n === 1 ? "" : "s"}`;

// The one line the ledger and the status page share.
export const statusLine = (r: DriftReport | null, now: Date): string =>
  r
    ? `Checked against Hedera ${timeAgo(new Date(r.at), now)} · ${plural(r.differences.length)}`
    : "Not checked against Hedera yet";

const hbar = (minor: string) => formatHbar(tinybar(BigInt(minor)));

export const statusViewModel = (r: DriftReport | null, now: Date) => ({
  line: statusLine(r, now),
  stamp: r === null ? "Not checked" : r.differences.length === 0 ? "In step" : "Differences",
  rows: (r?.differences ?? []).map((d, i) => {
    const id = d.scheduleId ?? d.txId ?? d.paymentId ?? "";
    return {
      key: `${d.kind}|${id}|${i}`,
      kind: KIND[d.kind],
      detail: d.detail,
      id,
      href: d.scheduleId ? hashscanSchedule(d.scheduleId) : hashscanTx(id),
    };
  }),
  healed: (r?.healed ?? []).map((h) => ({ key: h.step, text: `${STEP[h.step]}: ${h.fixed}` })),
  notes: r?.notes ?? [],
  balance: r?.balance
    ? `The mirror shows ${hbar(r.balance.mirror)} HBAR in escrow; open escrows hold ${hbar(r.balance.held)} HBAR of it. Information only.`
    : null,
});
