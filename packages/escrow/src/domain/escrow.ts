import type { AccountId, Money, PaymentId } from "@epitropos/shared-kernel";
import type { CheckMeasure, Verdict } from "./check.ts";
import type { AgentDecision } from "./decision.ts";

// Every state an escrow can be in; the store's CHECK constraint is kept to this list by a test.
export const ESCROW_STATES = [
  "opened",
  "clock_running",
  "passed",
  "cancelling",
  "awaiting_approval",
  "agent_cancelling",
  "cancelled_by_agent",
  "paid_out",
  "failed",
  "refunded",
  "refunded_late",
  "refunded_direct",
] as const;
export type EscrowState = (typeof ESCROW_STATES)[number];

export type TxKind = "payment" | "schedule" | "cancel" | "payout" | "refund" | "log" | "receipt";

export type Escrow = {
  readonly paymentId: PaymentId;
  readonly buyer: AccountId;
  readonly seller: string;
  // Where a passing check sends the seller share, fixed at purchase; null on escrows opened before it was kept.
  readonly payTo: AccountId | null;
  readonly price: Money;
  readonly state: EscrowState;
  readonly version: number;
  readonly scheduleId: string | null;
  readonly expiresAt: Date | null;
  readonly verdict: Verdict | null;
  readonly measured: CheckMeasure | null;
  // What the AI judge said about a passing answer; null when it was never asked.
  readonly decision: AgentDecision | null;
  readonly txs: Readonly<Partial<Record<TxKind, string>>>;
  readonly logPending: boolean;
  // True once the Hedera fees this escrow caused are booked as one ledger cost row.
  readonly costed: boolean;
  // When the payout recovery last tried to pay, so it never sends twice while one may still land.
  readonly payoutTriedAt: Date | null;
  readonly createdAt: Date;
};

// What the escrow needs to know about a settled payment, whichever gateway took it.
export type Settlement = { paymentId: PaymentId; payer: AccountId; amount: Money };

export class IllegalTransition extends Error {
  constructor(from: EscrowState, to: EscrowState) {
    super(`escrow cannot move from ${from} to ${to}`);
  }
}

const ALLOWED: Readonly<Record<EscrowState, readonly EscrowState[]>> = {
  opened: ["clock_running", "refunded_direct"],
  // refunded_late: the schedule ran on its own before the check was saved.
  clock_running: ["passed", "failed", "refunded_late"],
  passed: ["cancelling", "refunded_late", "awaiting_approval", "agent_cancelling"],
  cancelling: ["paid_out", "refunded_late"],
  awaiting_approval: ["refunded_late"],
  agent_cancelling: ["cancelled_by_agent", "refunded_late"],
  cancelled_by_agent: [],
  failed: ["refunded"],
  paid_out: [],
  refunded: [],
  refunded_late: [],
  refunded_direct: [],
};

export const newEscrow = (
  s: Settlement,
  seller: string,
  now: Date,
  payTo: AccountId | null = null,
): Escrow => ({
  paymentId: s.paymentId,
  buyer: s.payer,
  seller,
  payTo,
  price: s.amount,
  state: "opened",
  version: 0,
  scheduleId: null,
  expiresAt: null,
  verdict: null,
  measured: null,
  decision: null,
  txs: {},
  logPending: false,
  costed: false,
  payoutTriedAt: null,
  createdAt: now,
});

export const transition = (
  e: Escrow,
  to: EscrowState,
  patch: Partial<Omit<Escrow, "paymentId" | "state" | "version">> = {},
): Escrow => {
  if (!ALLOWED[e.state].includes(to)) throw new IllegalTransition(e.state, to);
  return { ...e, ...patch, state: to, version: e.version + 1 };
};

export const FINAL_STATES: readonly EscrowState[] = [
  "paid_out",
  "refunded",
  "refunded_late",
  "refunded_direct",
  "cancelled_by_agent",
];

// Bookkeeping that does not move the escrow through its lifecycle, still version checked.
export const amend = (
  e: Escrow,
  patch: Partial<Pick<Escrow, "txs" | "logPending" | "costed" | "payoutTriedAt" | "decision">>,
): Escrow => ({ ...e, ...patch, version: e.version + 1 });

// Hedera needs a few seconds to delete a schedule; too close to expiry the refund wins the race.
export const canCancel = (e: Escrow, now: Date, guardSec = 20): boolean =>
  e.state === "passed" &&
  e.expiresAt !== null &&
  e.expiresAt.getTime() - now.getTime() >= guardSec * 1000;
