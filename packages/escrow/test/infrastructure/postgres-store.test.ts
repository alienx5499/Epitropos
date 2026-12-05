import { afterAll, describe, expect, test } from "bun:test";
import { type AccountId, tinybar } from "@epitropos/shared-kernel";
import type { EscrowStore } from "../../src/application/ports.ts";
import type { DriftReport } from "../../src/domain/drift.ts";
import { FINAL_STATES, transition } from "../../src/domain/escrow.ts";
import { PostgresAuditStore } from "../../src/infrastructure/store/audit-store.ts";
import { fromRow, toParams } from "../../src/infrastructure/store/escrow-row.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { migrate } from "../../src/infrastructure/store/migrate.ts";
import {
  neonSql,
  PostgresEscrowStore,
  type Sql,
} from "../../src/infrastructure/store/postgres-store.ts";
import { pid, stored } from "../support/escrows.ts";
import { escrowStoreContract } from "../support/store-contract.ts";

describe("postgres row mapping", () => {
  test("an escrow survives a trip through its row form", async () => {
    const mem = new MemoryEscrowStore();
    const e = transition(
      await stored(mem, 1, "clock_running", { payTo: "0.0.7001" as AccountId }),
      "failed",
      {
        verdict: { kind: "fail", reasons: ["stale", "too_slow"] },
        measured: { latencyMs: 2400, ageSec: 700, at: new Date("2026-12-05T09:00:10Z") },
        logPending: true,
      },
    );
    const p = toParams(e);
    const row = {
      payment_id: p[0],
      state: p[1],
      version: p[2],
      buyer: p[3],
      seller: p[4],
      price: String(p[5]),
      asset: p[6],
      schedule_id: p[7],
      expires_at: p[8] === null ? null : new Date(p[8] as string),
      verdict: JSON.parse(p[9] as string),
      txs: JSON.parse(p[10] as string),
      log_pending: p[11],
      costed: p[12],
      created_at: new Date(p[13] as string),
      pay_to: p[14],
      payout_tried_at: p[15] === null ? null : new Date(p[15] as string),
      measured: p[16] === null ? null : JSON.parse(p[16] as string),
    };
    expect(fromRow(row)).toEqual(e);
  });

  test("an HTS price keeps its token id", async () => {
    const mem = new MemoryEscrowStore();
    const e = await stored(mem, 2, "opened", {
      price: { minor: 5n, asset: { hts: "0.0.429274", decimals: 6 } },
    });
    expect(toParams(e)[6]).toBe("0.0.429274");
    expect(toParams({ ...e, price: tinybar(5n) })[6]).toBe("HBAR");
  });
});

describe("postgres queries", () => {
  test("save sends exactly the parameters its statement uses", async () => {
    const seen: { text: string; params: unknown[] }[] = [];
    const sql: Sql = async (text, params) => {
      seen.push({ text, params });
      return [{ payment_id: "x" }];
    };
    const e = await stored(new MemoryEscrowStore(), 1, "clock_running");
    await new PostgresEscrowStore(sql).save(
      transition(e, "failed", { verdict: { kind: "fail", reasons: ["stale"] } }),
      1,
    );
    const call = seen[0];
    expect(call).toBeDefined();
    const used = new Set([...(call?.text.matchAll(/\$(\d+)/g) ?? [])].map((m) => Number(m[1])));
    // Postgres rejects a statement whose parameter list has a slot the text never references.
    expect([...used].sort((a, b) => a - b)).toEqual((call?.params ?? []).map((_, i) => i + 1));
  });

  test("ledger totals are one aggregate with builders as a parameter, not loaded rows", async () => {
    const seen: { text: string; params: unknown[] }[] = [];
    const sql: Sql = async (text, params) => {
      seen.push({ text, params });
      return [
        {
          all_income: "80",
          outside_income: "30",
          costs: "5",
          inference_costs: "2",
          outside_payers: ["0.0.9001"],
        },
      ];
    };
    const totals = await new PostgresEscrowStore(sql).ledgerTotals(new Set(["0.0.100"]));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.params).toEqual([["0.0.100"]]);
    expect(totals.outsideIncome.minor).toBe(30n);
    expect(totals.inferenceCosts.minor).toBe(2n);
    expect(totals.net.minor).toBe(73n);
    expect(totals.outsidePayers).toEqual(["0.0.9001"]);
  });

  test("a page asks for one row more than it returns, to know if there is a next", async () => {
    const seen: unknown[][] = [];
    const sql: Sql = async (_t, params) => {
      seen.push(params);
      return [];
    };
    const page = await new PostgresEscrowStore(sql).ledgerPage(null, 50);
    expect(seen[0]).toContain(51);
    expect(page).toEqual({ rows: [], next: null });
  });

  test("a page row says whether its escrow has a receipt, from the same query", async () => {
    const seen: string[] = [];
    const base = { at: "2026-12-06T09:00:00Z", kind: "payout", payer: "0.0.9001", amount: "5" };
    const sql: Sql = async (text) => {
      seen.push(text);
      return [
        { ...base, payment_id: pid(1), tx_id: "0.0.1@1.1", receipted: true },
        { ...base, payment_id: pid(2), tx_id: "0.0.1@1.2", receipted: null },
      ];
    };
    const page = await new PostgresEscrowStore(sql).ledgerPage(null, 50);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("LEFT JOIN escrows");
    expect(page.rows.map((r) => r.receipted)).toEqual([true, false]);
  });

  test("unreceipted escrows are one bounded query over the final states", async () => {
    const seen: { text: string; params: unknown[] }[] = [];
    const sql: Sql = async (text, params) => {
      seen.push({ text, params });
      return [];
    };
    expect(await new PostgresEscrowStore(sql).listUnreceipted(10)).toEqual([]);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.params).toEqual([FINAL_STATES, 10]);
    expect(seen[0]?.text).toContain("NOT txs ? 'receipt'");
  });

  test("ids in a page cursor are compared byte by byte, like the memory store", () => {
    expect(pid(1) < pid(2)).toBe(true);
  });
});

// Runs the shared store contract against a real database; writes rows, so only on purpose.
// Each store gets throwaway tables of its own, dropped at the end.
const live = process.env.RUN_LIVE === "1" && Boolean(process.env.DATABASE_URL);
if (live) {
  const sql = neonSql(process.env.DATABASE_URL ?? "");
  const made: string[] = [];
  let n = 0;
  const lazy = (prefix: string): EscrowStore => {
    const store = new PostgresEscrowStore(sql, prefix);
    const ready = migrate(sql, prefix);
    return new Proxy(store, {
      get: (target, key) => {
        const v = Reflect.get(target, key);
        return typeof v === "function"
          ? async (...args: unknown[]) => {
              await ready;
              return v.apply(target, args);
            }
          : v;
      },
    });
  };
  escrowStoreContract("postgres (live)", () => {
    const prefix = `ctest${Date.now() % 1e8}_${n++}_`;
    made.push(prefix);
    return lazy(prefix);
  });
  test("the audit store keeps only the newest report against a live database", async () => {
    const prefix = `atest${Date.now() % 1e8}_`;
    made.push(prefix);
    await migrate(sql, prefix);
    const audits = new PostgresAuditStore(sql, prefix);
    expect(await audits.lastAudit()).toBe(null);
    const report = (at: string): DriftReport => ({
      at,
      from: at,
      until: at,
      differences: [],
      balance: { mirror: "10", held: "4" },
      healed: [{ step: "opens", fixed: 1 }],
      notes: [],
    });
    await audits.saveAudit(report("2026-12-07T10:00:00.000Z"));
    await audits.saveAudit(report("2026-12-07T11:00:00.000Z"));
    expect(await audits.lastAudit()).toEqual(report("2026-12-07T11:00:00.000Z"));
  }, 30_000);

  test("a rebuilt row is written once and not replayed into reputation, against a live database", async () => {
    const prefix = `htest${Date.now() % 1e8}_`;
    made.push(prefix);
    await migrate(sql, prefix);
    const store = new PostgresEscrowStore(sql, prefix);
    const e = await stored(new MemoryEscrowStore(), 1, "refunded_late");
    expect(await store.insertHistoric(e)).toBe(true);
    expect(await store.insertHistoric({ ...e, state: "paid_out" })).toBe(false);
    expect((await store.get(e.paymentId))?.state).toBe("refunded_late");
    expect(await store.listUnreputed(10)).toEqual([]);
  }, 30_000);

  // One DROP for every throwaway table: a round trip per table to Neon outran the 5 s hook limit.
  afterAll(async () => {
    if (made.length === 0) return;
    const tables = made
      .flatMap((p) =>
        ["escrows", "ledger", "seller_spend", "reputation", "audit"].map((t) => p + t),
      )
      .join(", ");
    await sql(`DROP TABLE IF EXISTS ${tables}`, []);
  }, 30_000);
}
