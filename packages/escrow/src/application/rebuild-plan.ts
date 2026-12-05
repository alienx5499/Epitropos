import type { AccountId, PaymentId } from "@epitropos/shared-kernel";
import type { FailReason, Verdict } from "../domain/check.ts";
import { type IncomingTransfer, txKey } from "../domain/drift.ts";
import { type Escrow, type EscrowState, newEscrow } from "../domain/escrow.ts";

// What the mirror shows about the escrow's schedules, its own transfers and its check log.
export type ChainSchedule = {
  readonly scheduleId: string;
  readonly memo: string;
  // Consensus timestamps, which also name the create and the run on HashScan.
  readonly createdStamp: string;
  readonly executedStamp: string | null;
  readonly deleted: boolean;
  readonly expiresAt: Date | null;
};
export type ChainDebit = {
  readonly txId: string;
  readonly memo: string;
  readonly credits: readonly { account: string; amount: bigint }[];
};
export type ChainVerdict = {
  readonly paymentId: string;
  readonly seller: string;
  readonly verdict: "pass" | "fail";
  readonly reasons: readonly FailReason[];
  readonly latencyMs: number;
  readonly ageSec: number | null;
  readonly at: Date;
  readonly logTx: string;
};
export type ChainHistory = {
  readonly payments: readonly IncomingTransfer[];
  readonly schedules: readonly ChainSchedule[];
  readonly debits: readonly ChainDebit[];
  readonly verdicts: readonly ChainVerdict[];
};

export type RebuildPlan = {
  readonly paymentId: string;
  readonly action: "write" | "exists" | "conflict" | "skip";
  readonly reason: string;
  readonly escrow: Escrow | null;
};

const MEMO = /^epitropos:(refund|payout|cancelled-by-agent):(.+)$/;
const memoOf = (memo: string) => {
  const m = MEMO.exec(memo);
  return m ? { kind: m[1] as string, id: m[2] as string } : null;
};

type Evidence = {
  id: string;
  schedule?: ChainSchedule;
  refund?: ChainDebit;
  payout?: ChainDebit;
  cancel?: ChainDebit;
  verdict?: ChainVerdict;
};

// The id as the app wrote it in a memo or the log, so a written row keys exactly like the original.
const gather = (h: ChainHistory): Map<string, Evidence> => {
  const out = new Map<string, Evidence>();
  const at = (id: string) => {
    const k = txKey(id);
    const e = out.get(k) ?? { id };
    out.set(k, e);
    return e;
  };
  for (const s of h.schedules) {
    const m = memoOf(s.memo);
    if (m?.kind === "refund") at(m.id).schedule = s;
  }
  for (const d of h.debits) {
    const m = memoOf(d.memo);
    if (!m) continue;
    const e = at(m.id);
    if (m.kind === "refund") e.refund = d;
    else if (m.kind === "payout") e.payout = d;
    else e.cancel = d;
  }
  for (const v of h.verdicts) at(v.paymentId).verdict = v;
  return out;
};

// The account that paid the price: the one sender other than the fee payer, or the fee payer
// itself when it was the only sender. More than one candidate is a guess, so null.
const buyerOf = (p: IncomingTransfer): string | null => {
  const feePayer = p.txId.split("@")[0] ?? "";
  const others = p.senders.filter((s) => s !== feePayer);
  if (others.length === 1) return others[0] ?? null;
  return others.length === 0 && p.senders.includes(feePayer) ? feePayer : null;
};

type Outcome = { state: EscrowState; txs: Escrow["txs"] } | { skip: string };

// Only outcomes the chain proves; anything that would need a guess is left to a person.
const outcome = (e: Evidence): Outcome => {
  const s = e.schedule;
  const ends = [e.refund, e.payout, e.cancel].filter(Boolean).length;
  if (ends > 1) return { skip: "more than one payout or refund under its memos" };
  if (e.payout) return { state: "paid_out", txs: { payout: e.payout.txId } };
  if (e.cancel) return { state: "cancelled_by_agent", txs: { refund: e.cancel.txId } };
  if (e.refund) return { state: "refunded_direct", txs: { refund: e.refund.txId } };
  if (!s) return { skip: "no schedule, payout or refund in the window" };
  if (s.executedStamp) {
    const state = e.verdict?.verdict === "fail" ? "refunded" : "refunded_late";
    return { state, txs: { refund: s.executedStamp } };
  }
  if (s.deleted) return { skip: "schedule deleted but no payout found in the window" };
  if (e.verdict?.verdict === "pass") return { skip: "passed with a schedule still pending" };
  return { state: e.verdict ? "failed" : "clock_running", txs: {} };
};

const verdictOf = (v: ChainVerdict): Verdict =>
  v.verdict === "pass" ? { kind: "pass" } : { kind: "fail", reasons: v.reasons };

const build = (
  e: Evidence,
  p: IncomingTransfer,
  buyer: string,
  state: EscrowState,
  txs: Escrow["txs"],
): Escrow => {
  const v = e.verdict;
  // The seller's share is the payout's largest credit; the rest are network fees.
  const payTo =
    e.payout?.credits.reduce((a, b) => (b.amount > a.amount ? b : a), { account: "", amount: 0n })
      .account || null;
  return {
    ...newEscrow(
      { paymentId: e.id as PaymentId, payer: buyer as AccountId, amount: p.amount },
      v?.seller ?? "unknown",
      p.at,
      payTo as AccountId | null,
    ),
    state,
    scheduleId: e.schedule?.scheduleId ?? null,
    expiresAt: e.schedule?.expiresAt ?? null,
    verdict: v ? verdictOf(v) : null,
    measured: v ? { latencyMs: v.latencyMs, ageSec: v.ageSec, at: v.at } : null,
    txs: {
      payment: e.id,
      ...(e.schedule && { schedule: e.schedule.createdStamp }),
      ...txs,
      ...(v && { log: v.logTx }),
    },
  };
};

const differs = (a: Escrow, b: Escrow): string | null => {
  if (a.state !== b.state) return `stored ${a.state}, chain says ${b.state}`;
  if (a.price.minor !== b.price.minor)
    return `stored price ${a.price.minor}, chain ${b.price.minor}`;
  if (a.scheduleId !== b.scheduleId)
    return `stored schedule ${a.scheduleId}, chain ${b.scheduleId}`;
  return null;
};

// Rebuilds escrow rows from what the chain proves, one plan per payment id the escrow's memos or
// log name. Never overwrites: a stored row is only compared.
export const planRebuild = (h: ChainHistory, existing: readonly Escrow[]): RebuildPlan[] => {
  const stored = new Map(existing.map((e) => [txKey(e.paymentId), e]));
  const paid = new Map(h.payments.map((p) => [txKey(p.txId), p]));
  return [...gather(h)].map(([key, e]): RebuildPlan => {
    const skip = (reason: string): RebuildPlan => ({
      paymentId: e.id,
      action: "skip",
      reason,
      escrow: null,
    });
    const p = paid.get(key);
    if (!p) return skip("payment not in the window");
    const buyer = buyerOf(p);
    if (!buyer) return skip("payer is ambiguous");
    const o = outcome(e);
    if ("skip" in o) return skip(o.skip);
    const row = build(e, p, buyer, o.state, o.txs);
    const old = stored.get(key);
    if (!old) return { paymentId: e.id, action: "write", reason: row.state, escrow: row };
    const diff = differs(old, row);
    return diff
      ? { paymentId: e.id, action: "conflict", reason: diff, escrow: row }
      : { paymentId: e.id, action: "exists", reason: old.state, escrow: row };
  });
};
