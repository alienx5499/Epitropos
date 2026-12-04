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

// Version 0 inserts and loses to any existing row; otherwise the WHERE clause lets one of two
// racing writers win.
export const writeReputation = async (
  sql: Sql,
  table: string,
  seller: string,
  rep: SellerReputation,
  expectedVersion: number,
): Promise<void> => {
  const record = encodeReputation(rep);
  const rows =
    expectedVersion === 0
      ? await sql(
          `INSERT INTO ${table} (seller, version, record) VALUES ($1, 1, $2)
           ON CONFLICT (seller) DO NOTHING RETURNING seller`,
          [seller, record],
        )
      : await sql(
          `UPDATE ${table} SET version = version + 1, record = $2, updated_at = now()
           WHERE seller = $1 AND version = $3 RETURNING seller`,
          [seller, record, expectedVersion],
        );
  if (rows.length === 0) throw new StaleWrite(seller);
};
