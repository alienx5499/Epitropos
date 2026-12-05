import type { AccountId, Asset, Money, PaymentId } from "@epitropos/shared-kernel";
import { neon } from "@neondatabase/serverless";
import { StaleWrite } from "../../application/errors.ts";
import type { EscrowStore } from "../../application/ports.ts";
import { type StoredReputation, VERDICT_STATES } from "../../application/reputation-writer.ts";
import type { AgentDecision } from "../../domain/decision.ts";
import { type Escrow, type EscrowState, FINAL_STATES } from "../../domain/escrow.ts";
import type { LedgerEntry, LedgerRow, LedgerTotals } from "../../domain/ledger.ts";
import type { SellerReputation } from "../../domain/reputation.ts";
import {
  appendLedger,
  readLedgerCount,
  readLedgerPage,
  readLedgerRowsAt,
  readLedgerTotals,
} from "./postgres-ledger.ts";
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

  // For rows rebuilt from the chain: inserted only if absent, and already counted in reputation
  // and the seller cap in the same statement, so a lost row's history is never counted twice.
  async insertHistoric(e: Escrow): Promise<boolean> {
    const rows = await this.sql(
      `INSERT INTO ${this.escrows} (${COLUMNS}, reputed, cap_reserved)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, true, true)
       ON CONFLICT (payment_id) DO NOTHING RETURNING payment_id`,
      toParams(e),
    );
    return rows.length > 0;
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

  async listCreatedBetween(from: Date, until: Date, limit: number): Promise<Escrow[]> {
    const rows = await this.sql(
      `SELECT ${COLUMNS} FROM ${this.escrows} WHERE created_at >= $1 AND created_at <= $2
       ORDER BY created_at DESC LIMIT $3`,
      [from.toISOString(), until.toISOString(), limit],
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

  appendLedger(r: LedgerEntry): Promise<void> {
    return appendLedger(this.sql, this.ledger, r);
  }

  ledgerPage(
    cursor: string | null,
    limit: number,
  ): Promise<{ rows: LedgerRow[]; next: string | null }> {
    return readLedgerPage(this.sql, { ledger: this.ledger, escrows: this.escrows }, cursor, limit);
  }

  ledgerRowsAt(offset: number, limit: number): Promise<LedgerRow[]> {
    return readLedgerRowsAt(
      this.sql,
      { ledger: this.ledger, escrows: this.escrows },
      offset,
      limit,
    );
  }

  ledgerCount(): Promise<number> {
    return readLedgerCount(this.sql, this.ledger);
  }

  ledgerTotals(builders: ReadonlySet<string>): Promise<LedgerTotals> {
    return readLedgerTotals(this.sql, this.ledger, builders);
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
