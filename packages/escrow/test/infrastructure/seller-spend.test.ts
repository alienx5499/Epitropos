import { afterAll, describe, expect, test } from "bun:test";
import { tinybar } from "@epitropos/shared-kernel";
import type { EscrowStore } from "../../src/application/ports.ts";
import { transition } from "../../src/domain/escrow.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { migrate, schemaStatements } from "../../src/infrastructure/store/migrate.ts";
import { neonSql, PostgresEscrowStore } from "../../src/infrastructure/store/postgres-store.ts";
import { pid, stored } from "../support/escrows.ts";

const cap = tinybar(1_200_000_000n);

const claim = async (store: EscrowStore, n: number) => {
  const e = await store.get(pid(n));
  if (!e) throw new Error(`escrow ${n} missing`);
  return store.saveWithinSellerCap(transition(e, "cancelling"), e.version, cap);
};

// Escrows paid out or mid payout before the cap existed (1000 for this seller), plus ones that
// must not count: refunded, an HTS price, another seller.
const scenario = async (store: EscrowStore, backfill: () => Promise<void>) => {
  await stored(store, 1, "paid_out");
  await stored(store, 2, "cancelling");
  await stored(store, 3, "refunded");
  await stored(store, 4, "paid_out", {
    price: { minor: 9n, asset: { hts: "0.0.1", decimals: 6 } },
  });
  await stored(store, 5, "paid_out", { seller: "other.eth" });
  for (const n of [6, 7]) await stored(store, n, "passed", { price: tinybar(100_000_000n) });
  await stored(store, 8, "passed", { price: tinybar(1n) });
  await backfill();
  await backfill();
  // A live claim that later ends refunded_late keeps its reservation and is not added again.
  expect(await claim(store, 6)).toBe(true);
  const claimed = await store.get(pid(6));
  if (!claimed) throw new Error("escrow 6 missing");
  await store.save(transition(claimed, "refunded_late"), claimed.version);
  await backfill();
  // 1000 + 100 reserved, so exactly 100 more fits and then nothing does.
  expect(await claim(store, 7)).toBe(true);
  expect(await claim(store, 8)).toBe(false);
};

describe("seller spend backfill", () => {
  test("the memory store counts old payouts once, however often the backfill runs", async () => {
    const store = new MemoryEscrowStore();
    await scenario(store, async () => store.backfillSellerSpend());
  });

  test("the migration marks the rows it adds in the same statement and adds, never replaces", () => {
    const statements = schemaStatements("p_");
    const create = statements.findIndex((s) =>
      s.includes("CREATE TABLE IF NOT EXISTS p_seller_spend"),
    );
    const fill = statements.findIndex((s) => s.includes("INSERT INTO p_seller_spend"));
    expect(create).toBeGreaterThanOrEqual(0);
    expect(fill).toBeGreaterThan(create);
    const sql = statements[fill] ?? "";
    expect(sql).toContain("UPDATE p_escrows SET cap_reserved = true");
    expect(sql).toContain(
      "NOT cap_reserved AND asset = 'HBAR' AND state IN ('cancelling', 'paid_out')",
    );
    expect(sql).toContain("reserved = p_seller_spend.reserved + excluded.reserved");
  });
});

// Writes rows to throwaway tables, so only on purpose.
const live = process.env.RUN_LIVE === "1" && Boolean(process.env.DATABASE_URL);
if (live) {
  const sql = neonSql(process.env.DATABASE_URL ?? "");
  const prefix = `cspend${Date.now() % 1e8}_`;
  test("migration reruns count old payouts once against a live database", async () => {
    await migrate(sql, prefix);
    await scenario(new PostgresEscrowStore(sql, prefix), () => migrate(sql, prefix));
  }, 60_000);
  afterAll(async () => {
    const tables = ["escrows", "ledger", "seller_spend", "reputation"].map((t) => prefix + t);
    await sql(`DROP TABLE IF EXISTS ${tables.join(", ")}`, []);
  }, 30_000);
}
