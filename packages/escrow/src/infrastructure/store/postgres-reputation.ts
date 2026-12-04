import type { PaymentId } from "@epitropos/shared-kernel";
import { StaleWrite } from "../../application/errors.ts";
import type { StoredReputation } from "../../application/reputation-writer.ts";
import {
  decodeReputation,
  encodeReputation,
  type SellerReputation,
  unreadableReputation,
} from "../../domain/reputation.ts";
import type { Sql } from "./postgres-store.ts";

export const readReputations = async (
  sql: Sql,
  table: string,
  sellers: readonly string[],
): Promise<Map<string, StoredReputation>> => {
  const rows = await sql(`SELECT seller, version, record FROM ${table} WHERE seller = ANY($1)`, [
    sellers,
  ]);
  return new Map(
    rows.map((r) => [
      String(r.seller),
      {
        // A row this code cannot read means the table was edited by hand: refuse the seller.
        rep: decodeReputation(String(r.record), null) ?? unreadableReputation(),
        version: Number(r.version),
      },
    ]),
  );
};

// One statement saves the reputation and marks the escrow counted, and the mark is what gates the
// save, so a verdict is counted once however often it is retried. Version 0 inserts and loses to
// any existing row; otherwise the version check lets one of two racing writers win.
export const writeReputation = async (
  sql: Sql,
  tables: { reputation: string; escrows: string },
  seller: string,
  rep: SellerReputation,
  expectedVersion: number,
  paymentId: PaymentId,
): Promise<boolean> => {
  const { reputation, escrows } = tables;
  const uncounted = `EXISTS (SELECT 1 FROM ${escrows} WHERE payment_id = $3 AND reputed = false)`;
  const save =
    expectedVersion === 0
      ? `INSERT INTO ${reputation} (seller, version, record) SELECT $1, 1, $2 WHERE ${uncounted}
         ON CONFLICT (seller) DO NOTHING RETURNING seller`
      : `UPDATE ${reputation} SET version = version + 1, record = $2, updated_at = now()
         WHERE seller = $1 AND version = $4 AND ${uncounted} RETURNING seller`;
  const params = [seller, encodeReputation(rep), paymentId];
  const rows = await sql(
    `WITH saved AS (${save})
     UPDATE ${escrows} SET reputed = true WHERE payment_id = $3 AND EXISTS (SELECT 1 FROM saved)
     RETURNING payment_id`,
    expectedVersion === 0 ? params : [...params, expectedVersion],
  );
  if (rows.length > 0) return true;
  const mark = await sql(`SELECT reputed FROM ${escrows} WHERE payment_id = $1`, [paymentId]);
  if (mark[0]?.reputed === false) throw new StaleWrite(seller);
  return false;
};
