import type { AuditStore } from "../../application/ports.ts";
import type { DriftReport } from "../../domain/drift.ts";
import type { Sql } from "./postgres-store.ts";

export class MemoryAuditStore implements AuditStore {
  private last: DriftReport | null = null;

  async saveAudit(r: DriftReport): Promise<void> {
    this.last = r;
  }

  async lastAudit(): Promise<DriftReport | null> {
    return this.last;
  }
}

// One row, overwritten by each run, so the table never grows.
export class PostgresAuditStore implements AuditStore {
  private readonly table: string;

  constructor(
    private readonly sql: Sql,
    prefix = "",
  ) {
    if (!/^[a-z0-9_]*$/.test(prefix)) throw new RangeError("table prefix must be [a-z0-9_]");
    this.table = `${prefix}audit`;
  }

  async saveAudit(r: DriftReport): Promise<void> {
    await this.sql(
      `INSERT INTO ${this.table} (id, at, report) VALUES ('last', $1, $2)
       ON CONFLICT (id) DO UPDATE SET at = excluded.at, report = excluded.report`,
      [r.at, JSON.stringify(r)],
    );
  }

  async lastAudit(): Promise<DriftReport | null> {
    const rows = await this.sql(`SELECT report FROM ${this.table} WHERE id = 'last'`, []);
    const v = rows[0]?.report;
    if (v === undefined) return null;
    return (typeof v === "string" ? JSON.parse(v) : v) as DriftReport;
  }
}
