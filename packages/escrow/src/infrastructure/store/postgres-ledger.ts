import { type AccountId, type PaymentId, tinybar } from "@epitropos/shared-kernel";
import type { LedgerEntry, LedgerRow, LedgerTotals } from "../../domain/ledger.ts";
import { date } from "./pg-values.ts";
import type { Sql } from "./postgres-store.ts";

const ledgerFromRow = (r: Record<string, unknown>): LedgerEntry => ({
  paymentId: String(r.payment_id) as PaymentId,
  at: date(r.at),
  payer: String(r.payer) as AccountId,
  kind: String(r.kind) as LedgerEntry["kind"],
  amount: tinybar(BigInt(String(r.amount))),
  txId: String(r.tx_id),
});

const cursorOf = (r: LedgerEntry) => `${r.at.toISOString()}|${r.paymentId}|${r.kind}`;

export const appendLedger = async (sql: Sql, table: string, r: LedgerEntry): Promise<void> => {
  await sql(
    `INSERT INTO ${table} (at, payment_id, kind, payer, amount, tx_id)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (payment_id, kind) DO NOTHING`,
    [r.at.toISOString(), r.paymentId, r.kind, r.payer, r.amount.minor.toString(), r.txId],
  );
};

// Keyset pagination on (at, payment_id, kind), newest first: cost stays flat however deep the page is.
export const readLedgerPage = async (
  sql: Sql,
  tables: { ledger: string; escrows: string },
  cursor: string | null,
  limit: number,
): Promise<{ rows: LedgerRow[]; next: string | null }> => {
  const [at, id, kind] = cursor ? cursor.split("|") : [null, null, null];
  const where = cursor ? "WHERE (l.at, l.payment_id, l.kind) < ($1::timestamptz, $2, $3)" : "";
  const params = cursor ? [at, id, kind, limit + 1] : [limit + 1];
  // One join on the primary key, so the receipt flag costs no query per row.
  const rows = await sql(
    `SELECT l.*, e.txs ? 'receipt' AS receipted FROM ${tables.ledger} l LEFT JOIN ${tables.escrows} e
     USING (payment_id) ${where} ORDER BY l.at DESC, l.payment_id DESC, l.kind DESC LIMIT $${params.length}`,
    params,
  );
  const page = rows
    .slice(0, limit)
    .map((r) => ({ ...ledgerFromRow(r), receipted: r.receipted === true }));
  const last = page.at(-1);
  return { rows: page, next: rows.length > limit && last ? cursorOf(last) : null };
};

// Offset paging for page numbers; the page is bounded by the caller, so the skipped rows stay few.
export const readLedgerRowsAt = async (
  sql: Sql,
  tables: { ledger: string; escrows: string },
  offset: number,
  limit: number,
): Promise<LedgerRow[]> => {
  const rows = await sql(
    `SELECT l.*, e.txs ? 'receipt' AS receipted FROM ${tables.ledger} l LEFT JOIN ${tables.escrows} e
     USING (payment_id) ORDER BY l.at DESC, l.payment_id DESC, l.kind DESC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return rows.map((r) => ({ ...ledgerFromRow(r), receipted: r.receipted === true }));
};

export const readLedgerCount = async (sql: Sql, table: string): Promise<number> => {
  const rows = await sql(`SELECT count(*)::int AS n FROM ${table}`, []);
  return Number(rows[0]?.n ?? 0);
};

export const readLedgerTotals = async (
  sql: Sql,
  table: string,
  builders: ReadonlySet<string>,
): Promise<LedgerTotals> => {
  const rows = await sql(
    `SELECT
       COALESCE(SUM(amount) FILTER (WHERE kind = 'fee_income'), 0) AS all_income,
       COALESCE(SUM(amount) FILTER (WHERE kind = 'fee_income' AND payer <> ALL($1)), 0) AS outside_income,
       COALESCE(SUM(amount) FILTER (WHERE kind = 'cost'), 0) AS costs,
       COALESCE(SUM(amount) FILTER (WHERE kind = 'inference_cost'), 0) AS inference_costs,
       COALESCE(array_agg(DISTINCT payer) FILTER (WHERE kind = 'fee_income' AND payer <> ALL($1)), '{}') AS outside_payers
     FROM ${table}`,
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
};
