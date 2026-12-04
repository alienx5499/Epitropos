import {
  type AccountId,
  type Asset,
  type Money,
  type PaymentId,
  tinybar,
} from "@epitropos/shared-kernel";
import { neon } from "@neondatabase/serverless";
import { StaleWrite } from "../../application/errors.ts";
import type { EscrowStore } from "../../application/ports.ts";
import { type StoredReputation, VERDICT_STATES } from "../../application/reputation-writer.ts";
import type { AgentDecision } from "../../domain/decision.ts";
import { type Escrow, type EscrowState, FINAL_STATES } from "../../domain/escrow.ts";
import type { LedgerEntry, LedgerRow, LedgerTotals } from "../../domain/ledger.ts";
import type { SellerReputation } from "../../domain/reputation.ts";
import { readReputations, writeReputation } from "./postgres-reputation.ts";

export type Sql = (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;

// HTTP queries: no pool to keep warm, which suits short-lived serverless functions.
export const neonSql = (url: string): Sql => {
  const sql = neon(url);
  return (text, params) => sql.query(text, params) as Promise<Record<string, unknown>[]>;
};

const COLUMNS =
  "payment_id, state, version, buyer, seller, price, asset, schedule_id, expires_at, verdict, txs, log_pending, costed, created_at, pay_to, payout_tried_at, measured, decision";

const assetText = (a: Asset) => (a === "HBAR" ? "HBAR" : a.hts);
const assetOf = (s: string): Asset => (s === "HBAR" ? "HBAR" : { hts: s, decimals: 6 });
const date = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));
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
  assetText(e.price.asset),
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
  price: { minor: BigInt(String(r.price)), asset: assetOf(String(r.asset)) },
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

const SET = `state=$2, version=$3, schedule_id=$4, expires_at=$5, verdict=$6, txs=$7,
  log_pending=$8, costed=$9, payout_tried_at=$10, measured=$11, decision=$12, updated_at=now()`;

// Postgres cannot type a parameter the statement never uses, so only the columns that change go.
const saveParams = (p: unknown[], expectedVersion: number): unknown[] => [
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

const ledgerFromRow = (r: Record<string, unknown>): LedgerEntry => ({
  paymentId: String(r.payment_id) as PaymentId,
  at: date(r.at),
  payer: String(r.payer) as AccountId,
  kind: String(r.kind) as LedgerEntry["kind"],
  amount: tinybar(BigInt(String(r.amount))),
  txId: String(r.tx_id),
});

const cursorOf = (r: LedgerEntry) => `${r.at.toISOString()}|${r.paymentId}|${r.kind}`;

export class PostgresEscrowStore implements EscrowStore {
  private readonly escrows: string;
  private readonly ledger: string;
  private readonly spend: string;
  private readonly reputation: string;

  constructor(
    private readonly sql: Sql,
    prefix = "",
  ) {
    if (!/^[a-z0-9_]*$/.test(prefix)) throw new RangeError("table prefix must be [a-z0-9_]");
    this.escrows = `${prefix}escrows`;
    this.ledger = `${prefix}ledger`;
    this.spend = `${prefix}seller_spend`;
    this.reputation = `${prefix}reputation`;
  }

  async insertIfAbsent(e: Escrow): Promise<{ inserted: boolean; escrow: Escrow }> {
    const rows = await this.sql(
      `INSERT INTO ${this.escrows} (${COLUMNS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (payment_id) DO NOTHING RETURNING ${COLUMNS}`,
      toParams(e),
    );
    const mine = rows[0];
    if (mine) return { inserted: true, escrow: fromRow(mine) };
    const existing = await this.get(e.paymentId);
    if (!existing) throw new Error(`escrow ${e.paymentId} vanished during insert`);
    return { inserted: false, escrow: existing };
  }

  async get(id: PaymentId): Promise<Escrow | null> {
    const rows = await this.sql(`SELECT ${COLUMNS} FROM ${this.escrows} WHERE payment_id = $1`, [
      id,
    ]);
    return rows[0] ? fromRow(rows[0]) : null;
  }

  // The version check in the WHERE clause is what lets only one of two racing requests win.
  async save(e: Escrow, expectedVersion: number): Promise<void> {
    const rows = await this.sql(
      `UPDATE ${this.escrows} SET ${SET} WHERE payment_id=$1 AND version=$13 RETURNING payment_id`,
      saveParams(toParams(e), expectedVersion),
    );
    if (rows.length === 0) throw new StaleWrite(e.paymentId);
  }

  async listByState(states: readonly EscrowState[], limit: number): Promise<Escrow[]> {
    const rows = await this.sql(
      `SELECT ${COLUMNS} FROM ${this.escrows} WHERE state = ANY($1) ORDER BY updated_at LIMIT $2`,
      [states, limit],
    );
    return rows.map(fromRow);
  }

  async listLogPending(limit: number): Promise<Escrow[]> {
    const rows = await this.sql(
      `SELECT ${COLUMNS} FROM ${this.escrows} WHERE log_pending ORDER BY updated_at LIMIT $1`,
      [limit],
    );
    return rows.map(fromRow);
  }

  async listUncosted(limit: number): Promise<Escrow[]> {
    const rows = await this.sql(
      `SELECT ${COLUMNS} FROM ${this.escrows} WHERE NOT costed AND state = ANY($1)
       ORDER BY updated_at LIMIT $2`,
      [FINAL_STATES, limit],
    );
    return rows.map(fromRow);
  }

  // Mirrors owesReceipt; the partial index keeps this to escrows still without a receipt.
  async listUnreceipted(limit: number): Promise<Escrow[]> {
    const rows = await this.sql(
      `SELECT ${COLUMNS} FROM ${this.escrows}
       WHERE NOT txs ? 'receipt' AND state = ANY($1) AND verdict IS NOT NULL AND txs ? 'log'
         AND txs ? (CASE WHEN state = 'paid_out' THEN 'payout' ELSE 'refund' END)
       ORDER BY updated_at LIMIT $2`,
      [FINAL_STATES, limit],
    );
    return rows.map(fromRow);
  }

  // One statement: the seller's reserved total is bumped by a conditional upsert, whose row lock
  // makes two racing claims take turns, and the escrow moves only if the bump happened.
  // shortcut: a reservation is never released, so an escrow whose schedule ran after the claim
  // still counts toward the cap; the cap is a conservative ceiling. Release it if caps must be exact.
  async saveWithinSellerCap(e: Escrow, expectedVersion: number, cap: Money): Promise<boolean> {
    const rows = await this.sql(
      `WITH gate AS (
         INSERT INTO ${this.spend} (seller, reserved)
         SELECT $14::text, $15::bigint
         WHERE $15::bigint <= $16::bigint
           AND EXISTS (SELECT 1 FROM ${this.escrows} WHERE payment_id=$1 AND version=$13)
         ON CONFLICT (seller) DO UPDATE SET reserved = ${this.spend}.reserved + $15::bigint
           WHERE ${this.spend}.reserved + $15::bigint <= $16::bigint
         RETURNING 1)
       UPDATE ${this.escrows} SET ${SET}, cap_reserved=true WHERE payment_id=$1 AND version=$13
         AND EXISTS (SELECT 1 FROM gate) RETURNING payment_id`,
      [
        ...saveParams(toParams(e), expectedVersion),
        e.seller,
        e.price.minor.toString(),
        cap.minor.toString(),
      ],
    );
    if (rows.length > 0) return true;
    if ((await this.get(e.paymentId))?.version !== expectedVersion)
      throw new StaleWrite(e.paymentId);
    return false;
  }

  async appendLedger(r: LedgerEntry): Promise<void> {
    await this.sql(
      `INSERT INTO ${this.ledger} (at, payment_id, kind, payer, amount, tx_id)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (payment_id, kind) DO NOTHING`,
      [r.at.toISOString(), r.paymentId, r.kind, r.payer, r.amount.minor.toString(), r.txId],
    );
  }

  // Keyset pagination on (at, payment_id, kind): cost stays flat however deep the page is.
  async ledgerPage(
    cursor: string | null,
    limit: number,
  ): Promise<{ rows: LedgerRow[]; next: string | null }> {
    const [at, id, kind] = cursor ? cursor.split("|") : [null, null, null];
    const where = cursor ? "WHERE (l.at, l.payment_id, l.kind) > ($1::timestamptz, $2, $3)" : "";
    const params = cursor ? [at, id, kind, limit + 1] : [limit + 1];
    // One join on the primary key, so the receipt flag costs no query per row.
    const rows = await this.sql(
      `SELECT l.*, e.txs ? 'receipt' AS receipted FROM ${this.ledger} l LEFT JOIN ${this.escrows} e
       USING (payment_id) ${where} ORDER BY l.at, l.payment_id, l.kind LIMIT $${params.length}`,
      params,
    );
    const page = rows
      .slice(0, limit)
      .map((r) => ({ ...ledgerFromRow(r), receipted: r.receipted === true }));
    const last = page.at(-1);
    return { rows: page, next: rows.length > limit && last ? cursorOf(last) : null };
  }

  async ledgerTotals(builders: ReadonlySet<string>): Promise<LedgerTotals> {
    const rows = await this.sql(
      `SELECT
         COALESCE(SUM(amount) FILTER (WHERE kind = 'fee_income'), 0) AS all_income,
         COALESCE(SUM(amount) FILTER (WHERE kind = 'fee_income' AND payer <> ALL($1)), 0) AS outside_income,
         COALESCE(SUM(amount) FILTER (WHERE kind = 'cost'), 0) AS costs,
         COALESCE(SUM(amount) FILTER (WHERE kind = 'inference_cost'), 0) AS inference_costs,
         COALESCE(array_agg(DISTINCT payer) FILTER (WHERE kind = 'fee_income' AND payer <> ALL($1)), '{}') AS outside_payers
       FROM ${this.ledger}`,
      [[...builders]],
    );
    const r = rows[0] ?? {};
    const all = BigInt(String(r.all_income ?? 0));
    const costs = BigInt(String(r.costs ?? 0));
    const inference = BigInt(String(r.inference_costs ?? 0));
    return {
      allIncome: tinybar(all),
      outsideIncome: tinybar(BigInt(String(r.outside_income ?? 0))),
      costs: tinybar(costs),
      inferenceCosts: tinybar(inference),
      net: { minor: all - costs - inference, asset: "HBAR" },
      outsidePayers: (r.outside_payers as string[] | undefined) ?? [],
    };
  }

  reputations(sellers: readonly string[]): Promise<Map<string, StoredReputation>> {
    return readReputations(this.sql, this.reputation, sellers);
  }

  saveReputation(
    seller: string,
    rep: SellerReputation,
    expectedVersion: number,
    paymentId: PaymentId,
  ): Promise<boolean> {
    const tables = { reputation: this.reputation, escrows: this.escrows };
    return writeReputation(this.sql, tables, seller, rep, expectedVersion, paymentId);
  }

  async listUnreputed(limit: number): Promise<Escrow[]> {
    const rows = await this.sql(
      `SELECT ${COLUMNS} FROM ${this.escrows} WHERE reputed = false AND state = ANY($1)
       ORDER BY updated_at LIMIT $2`,
      [VERDICT_STATES, limit],
    );
    return rows.map(fromRow);
  }
}
