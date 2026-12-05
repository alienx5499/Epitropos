import {
  type DriftKind,
  type DriftReport,
  type DriftState,
  driftLight,
  driftState,
  type HealStep,
  type HealthReport,
  type Light,
} from "@epitropos/escrow";
import { formatHbarRounded, hashscanSchedule, hashscanTx } from "@epitropos/shared-kernel";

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

const BADGE_LEAD: Record<DriftState, (n: number) => string> = {
  never: () => "Not checked against Hedera yet",
  open: plural,
  stale: () => "Check is stale",
  healed: () => "Self-healed items",
  partial: () => "Partial check",
  clear: () => "All systems normal",
};

// The ledger's link badge: a light plus words, so colour is never the only signal.
export const badgeView = (r: DriftReport | null, now: Date) => {
  const state = driftState(r, now);
  const lead = BADGE_LEAD[state](r?.differences.length ?? 0);
  return {
    light: driftLight(state),
    text: r ? `${lead} · checked ${timeAgo(new Date(r.at), now)}` : lead,
  };
};

const BANNER: Record<Light, string> = {
  green: "All systems operational",
  yellow: "Degraded",
  red: "Issue",
  grey: "No data yet",
};

// Spoken beside each dot, for the same reason.
export const LIGHT_WORD: Record<Light, string> = {
  green: "Operational",
  yellow: "Degraded",
  red: "Issue",
  grey: "Not in use",
};

export const healthViewModel = (h: HealthReport, now: Date) => ({
  light: h.overall,
  label: BANNER[h.overall],
  checked: `Last checked ${timeAgo(new Date(h.at), now)}`,
  components: h.components.map((c) => ({
    key: c.key,
    name: c.name,
    light: c.light,
    word: LIGHT_WORD[c.light],
    text: c.text,
    latency: c.latencyMs === undefined ? null : `${c.latencyMs} ms`,
  })),
});

const hbar = (minor: string) => formatHbarRounded(BigInt(minor));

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
