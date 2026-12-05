import type { AccountId, PaymentId } from "@epitropos/shared-kernel";
import { assetFromLabel, assetLabel } from "@epitropos/shared-kernel";
import type { AgentDecision } from "../../domain/decision.ts";
import type { Escrow, EscrowState } from "../../domain/escrow.ts";
import { date } from "./pg-values.ts";

// How an escrow maps to and from its row in the escrows table.
export const COLUMNS =
  "payment_id, state, version, buyer, seller, price, asset, schedule_id, expires_at, verdict, txs, log_pending, costed, created_at, pay_to, payout_tried_at, measured, decision";

const json = (v: unknown): unknown => (typeof v === "string" ? JSON.parse(v) : v);

const measuredOf = (v: unknown): Escrow["measured"] => {
  const m = v as { latencyMs: number; ageSec: number | null; at: string };
  return { latencyMs: m.latencyMs, ageSec: m.ageSec, at: new Date(m.at) };
};

export const toParams = (e: Escrow): unknown[] => [
  e.paymentId,
  e.state,
  e.version,
  e.buyer,
  e.seller,
  e.price.minor.toString(),
  assetLabel(e.price.asset),
  e.scheduleId,
  e.expiresAt?.toISOString() ?? null,
  e.verdict === null ? null : JSON.stringify(e.verdict),
  JSON.stringify(e.txs),
  e.logPending,
  e.costed,
  e.createdAt.toISOString(),
  e.payTo,
  e.payoutTriedAt?.toISOString() ?? null,
  e.measured === null ? null : JSON.stringify(e.measured),
  e.decision === null ? null : JSON.stringify(e.decision),
];

export const fromRow = (r: Record<string, unknown>): Escrow => ({
  paymentId: String(r.payment_id) as PaymentId,
  state: String(r.state) as EscrowState,
  version: Number(r.version),
  buyer: String(r.buyer) as AccountId,
  seller: String(r.seller),
  payTo: r.pay_to == null ? null : (String(r.pay_to) as AccountId),
  price: { minor: BigInt(String(r.price)), asset: assetFromLabel(String(r.asset)) },
  scheduleId: r.schedule_id === null ? null : String(r.schedule_id),
  expiresAt: r.expires_at === null ? null : date(r.expires_at),
  verdict: r.verdict === null ? null : (json(r.verdict) as Escrow["verdict"]),
  measured: r.measured == null ? null : measuredOf(json(r.measured)),
  decision: r.decision == null ? null : (json(r.decision) as AgentDecision),
  txs: json(r.txs) as Escrow["txs"],
  logPending: Boolean(r.log_pending),
  costed: Boolean(r.costed),
  payoutTriedAt: r.payout_tried_at == null ? null : date(r.payout_tried_at),
  createdAt: date(r.created_at),
});

export const SET = `state=$2, version=$3, schedule_id=$4, expires_at=$5, verdict=$6, txs=$7,
  log_pending=$8, costed=$9, payout_tried_at=$10, measured=$11, decision=$12, updated_at=now()`;

// Postgres cannot type a parameter the statement never uses, so only the columns that change go.
export const saveParams = (p: unknown[], expectedVersion: number): unknown[] => [
  p[0],
  p[1],
  p[2],
  p[7],
  p[8],
  p[9],
  p[10],
  p[11],
  p[12],
  p[15],
  p[16],
  p[17],
  expectedVersion,
];
