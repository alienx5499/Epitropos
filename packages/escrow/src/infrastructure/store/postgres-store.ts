import type { Money, PaymentId } from "@epitropos/shared-kernel";
import { neon } from "@neondatabase/serverless";
import { StaleWrite } from "../../application/errors.ts";
import type { EscrowStore } from "../../application/ports.ts";
import { type StoredReputation, VERDICT_STATES } from "../../application/reputation-writer.ts";
import { type Escrow, type EscrowState, FINAL_STATES } from "../../domain/escrow.ts";
import type { LedgerEntry, LedgerRow, LedgerTotals } from "../../domain/ledger.ts";
import { SELLER_CAP_WINDOW_HOURS } from "../../domain/policy.ts";
import type { SellerReputation } from "../../domain/reputation.ts";
import { COLUMNS, fromRow, SET, saveParams, toParams } from "./escrow-row.ts";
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
  // makes two racing claims take turns, and the escrow moves only if the bump happened. A window
  // older than SELLER_CAP_WINDOW_HOURS starts over at this claim.
  // shortcut: a reservation is never released, so an escrow whose schedule ran after the claim
  // still counts toward the cap; the cap is a conservative ceiling. Release it if caps must be exact.
  async saveWithinSellerCap(e: Escrow, expectedVersion: number, cap: Money): Promise<boolean> {
    const rows = await this.sql(
      `WITH gate AS (
         INSERT INTO ${this.spend} (seller, reserved, window_start)
         SELECT $14::text, $15::bigint, now()
         WHERE $15::bigint <= $16::bigint
           AND EXISTS (SELECT 1 FROM ${this.escrows} WHERE payment_id=$1 AND version=$13)
         ON CONFLICT (seller) DO UPDATE SET
           reserved = CASE WHEN ${this.spend}.window_start < now() - make_interval(hours => $17)
             THEN $15::bigint ELSE ${this.spend}.reserved + $15::bigint END,
           window_start = CASE WHEN ${this.spend}.window_start < now() - make_interval(hours => $17)
             THEN now() ELSE ${this.spend}.window_start END
           WHERE CASE WHEN ${this.spend}.window_start < now() - make_interval(hours => $17)
             THEN $15::bigint ELSE ${this.spend}.reserved + $15::bigint END <= $16::bigint
         RETURNING 1)
       UPDATE ${this.escrows} SET ${SET}, cap_reserved=true WHERE payment_id=$1 AND version=$13
         AND EXISTS (SELECT 1 FROM gate) RETURNING payment_id`,
      [
        ...saveParams(toParams(e), expectedVersion),
        e.seller,
        e.price.minor.toString(),
        cap.minor.toString(),
        SELLER_CAP_WINDOW_HOURS,
      ],
    );
    if (rows.length > 0) return true;
    if ((await this.get(e.paymentId))?.version !== expectedVersion)
      throw new StaleWrite(e.paymentId);
    return false;
  }

  async sellerReserved(seller: string): Promise<bigint> {
    const rows = await this.sql(
      `SELECT CASE WHEN window_start < now() - make_interval(hours => $2) THEN 0 ELSE reserved END
         AS reserved FROM ${this.spend} WHERE seller = $1`,
      [seller, SELLER_CAP_WINDOW_HOURS],
    );
    return BigInt(String(rows[0]?.reserved ?? 0));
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
