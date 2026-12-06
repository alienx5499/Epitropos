import { assetLabel, type Money } from "@epitropos/shared-kernel";
import { type Escrow, type EscrowState, FINAL_STATES } from "./escrow.ts";

// A successful transfer that left the escrow account holding more than before.
export type IncomingTransfer = {
  readonly txId: string;
  // Every account the transfer debited, the fee payer included.
  readonly senders: readonly string[];
  readonly amount: Money;
  readonly at: Date;
};

export type DriftKind =
  | "unmatched_payment"
  | "schedule_mismatch"
  | "tx_missing"
  | "tx_failed"
  | "stuck";

// The existing recovery step that already handles this kind of difference, if any.
export type HealStep = "opens" | "refunds" | "payouts" | "agent_cancels";

export type Difference = {
  readonly kind: DriftKind;
  readonly paymentId: string | null;
  readonly txId: string | null;
  readonly scheduleId: string | null;
  readonly detail: string;
  readonly fix: HealStep | null;
};

// Plain JSON, amounts as tinybar strings, so it can be stored and sent to a page as is.
export type DriftReport = {
  readonly at: string;
  readonly from: string;
  readonly until: string;
  readonly differences: readonly Difference[];
  readonly balance: { readonly mirror: string; readonly held: string } | null;
  readonly healed: readonly { readonly step: HealStep; readonly fixed: number }[];
  readonly notes: readonly string[];
};

type Status = { executedAt: Date | null; deleted: boolean };

// A payment this close in time, with the same payer and amount, is named as a possible match.
const NEAR_MS = 180_000;

const sameMoney = (a: Money, b: Money) =>
  a.minor === b.minor && assetLabel(a.asset) === assetLabel(b.asset);
const shown = (m: Money) => `${m.minor} ${m.asset === "HBAR" ? "tinybar" : m.asset.hts}`;

// "0.0.1@12.000000034" and "0.0.1-12-34" name the same transaction.
export const txKey = (id: string): string => {
  const m = /^(\d+\.\d+\.\d+)[@-](\d+)[.-](\d+)$/.exec(id);
  return m ? `${m[1]}@${m[2]}.${BigInt(m[3] as string)}` : id;
};

const difference = (
  kind: DriftKind,
  detail: string,
  ids: Partial<Pick<Difference, "paymentId" | "txId" | "scheduleId" | "fix">>,
): Difference => ({
  kind,
  detail,
  paymentId: ids.paymentId ?? null,
  txId: ids.txId ?? null,
  scheduleId: ids.scheduleId ?? null,
  fix: ids.fix ?? null,
});

// Matches on the payment's transaction id only, since a payment id is that id. Anything else is
// reported with a reason rather than paired by a guess; float top-ups are not payments.
export const unmatchedPayments = (
  transfers: readonly IncomingTransfer[],
  rows: readonly Escrow[],
  float: ReadonlySet<string>,
): Difference[] => {
  const byTx = new Map(rows.map((e) => [txKey(e.paymentId), e]));
  const byBuyer = new Map<string, Escrow[]>();
  for (const e of rows) {
    const bucket = byBuyer.get(e.buyer);
    if (bucket) bucket.push(e);
    else byBuyer.set(e.buyer, [e]);
  }
  const out: Difference[] = [];
  for (const t of transfers) {
    const row = byTx.get(txKey(t.txId));
    if (row) {
      if (!sameMoney(row.price, t.amount)) {
        const detail = `row ${row.paymentId} records ${shown(row.price)}, chain shows ${shown(t.amount)}`;
        out.push(
          difference("unmatched_payment", detail, { paymentId: row.paymentId, txId: t.txId }),
        );
      }
      continue;
    }
    if (t.senders.some((s) => float.has(s))) continue;
    const near = t.senders
      .flatMap((s) => byBuyer.get(s) ?? [])
      .find(
        (e) =>
          sameMoney(e.price, t.amount) &&
          Math.abs(e.createdAt.getTime() - t.at.getTime()) <= NEAR_MS,
      );
    const detail = near
      ? `no row has this payment id; ${near.paymentId} has the same payer and amount`
      : `no row has this payment id (${shown(t.amount)} from ${t.senders.join(", ") || "unknown"})`;
    out.push(difference("unmatched_payment", detail, { txId: t.txId }));
  }
  return out;
};

const isFinal = (s: EscrowState) => FINAL_STATES.includes(s);

// A running clock whose schedule already ran or was deleted, or a final row whose schedule could
// still run. Schedules the mirror did not answer for are left out.
export const scheduleMismatches = (
  rows: readonly Escrow[],
  statuses: ReadonlyMap<string, Status>,
): Difference[] =>
  rows.flatMap((e) => {
    const s = e.scheduleId === null ? undefined : statuses.get(e.scheduleId);
    if (!s) return [];
    const ids = { paymentId: e.paymentId, scheduleId: e.scheduleId };
    if (e.state === "clock_running" && s.executedAt) {
      return [
        difference("schedule_mismatch", "clock running, schedule executed", {
          ...ids,
          fix: "refunds",
        }),
      ];
    }
    if (e.state === "clock_running" && s.deleted) {
      return [difference("schedule_mismatch", "clock running, schedule deleted", ids)];
    }
    if (isFinal(e.state) && !s.executedAt && !s.deleted) {
      return [difference("schedule_mismatch", `${e.state}, schedule still pending`, ids)];
    }
    return [];
  });

const STUCK_FIX: Partial<Record<EscrowState, HealStep>> = {
  opened: "opens",
  clock_running: "refunds",
  passed: "refunds",
  failed: "refunds",
  awaiting_approval: "refunds",
  cancelling: "payouts",
  agent_cancelling: "agent_cancels",
};

// Rows from before the expiry was kept count from their purchase.
export const stuckRows = (rows: readonly Escrow[], now: Date, graceSec: number): Difference[] =>
  rows.flatMap((e) => {
    if (isFinal(e.state)) return [];
    const late = now.getTime() - (e.expiresAt ?? e.createdAt).getTime() - graceSec * 1000;
    if (late < 0) return [];
    const minutes = Math.round((late + graceSec * 1000) / 60_000);
    return [
      difference("stuck", `${e.state} ${minutes} min past expiry`, {
        paymentId: e.paymentId,
        txId: e.paymentId,
        fix: STUCK_FIX[e.state] ?? null,
      }),
    ];
  });

// HBAR the escrow still owes someone: every payment not yet paid out or refunded.
export const heldHbar = (rows: readonly Escrow[]): bigint =>
  rows.reduce(
    (sum, e) => (!isFinal(e.state) && e.price.asset === "HBAR" ? sum + e.price.minor : sum),
    0n,
  );
