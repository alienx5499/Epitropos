import { afterAll, describe, expect, test } from "bun:test";
import { tinybar } from "@epitropos/shared-kernel";
import type { EscrowStore } from "../../src/application/ports.ts";
import { transition } from "../../src/domain/escrow.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { migrate, schemaStatements } from "../../src/infrastructure/store/migrate.ts";
import { neonSql, PostgresEscrowStore } from "../../src/infrastructure/store/postgres-store.ts";
import { pid, stored } from "../support/escrows.ts";

const cap = tinybar(1_200_000_000n);

// Escrows that already paid out or are mid payout before the cap existed, plus ones that must not count.
const seedHistory = async (store: EscrowStore) => {
  await stored(store, 1, "paid_out");
  await stored(store, 2, "cancelling");
  await stored(store, 3, "refunded");
  await stored(store, 4, "paid_out", {
    price: { minor: 9n, asset: { hts: "0.0.1", decimals: 6 } },
  });
  await stored(store, 5, "paid_out", { seller: "other.eth" });
  await stored(store, 6, "passed", { price: tinybar(100_000_000n) });
  await stored(store, 7, "passed", { price: tinybar(300_000_000n) });
};

// 1000 of the cap is already spent, so 100 more fits and a further 300 does not.
const expectCounted = async (store: EscrowStore) => {
  const e6 = await store.get(pid(6));
  const e7 = await store.get(pid(7));
  if (!e6 || !e7) throw new Error("seeded escrows missing");
  expect(await store.saveWithinSellerCap(transition(e6, "cancelling"), e6.version, cap)).toBe(true);
  expect(await store.saveWithinSellerCap(transition(e7, "cancelling"), e7.version, cap)).toBe(
    false,
  );
};

describe("seller spend backfill", () => {
  test("the memory store counts paid out and in-flight HBAR escrows before its first claim", async () => {
    const store = new MemoryEscrowStore();
    await seedHistory(store);
    await expectCounted(store);
  });

  test("the migration backfills after creating the cap table and never lowers a total", () => {
    const statements = schemaStatements("p_");
    const create = statements.findIndex((s) =>
      s.includes("CREATE TABLE IF NOT EXISTS p_seller_spend"),
    );
    const fill = statements.findIndex((s) => s.startsWith("INSERT INTO p_seller_spend"));
    expect(create).toBeGreaterThanOrEqual(0);
    expect(fill).toBeGreaterThan(create);
    const sql = statements[fill] ?? "";
    expect(sql).toContain("state IN ('cancelling', 'paid_out')");
    expect(sql).toContain("asset = 'HBAR'");
    expect(sql).toContain("GREATEST(p_seller_spend.reserved, excluded.reserved)");
  });
});

// Writes rows to throwaway tables, so only on purpose.
const live = process.env.RUN_LIVE === "1" && Boolean(process.env.DATABASE_URL);
if (live) {
  const sql = neonSql(process.env.DATABASE_URL ?? "");
  const prefix = `cspend${Date.now() % 1e8}_`;
  test("a rerun of the migration counts escrows that were there before the cap table", async () => {
    await migrate(sql, prefix);
    const store = new PostgresEscrowStore(sql, prefix);
    await seedHistory(store);
    await migrate(sql, prefix);
    await migrate(sql, prefix);
    await expectCounted(store);
  }, 30_000);
  afterAll(async () => {
    const tables = ["escrows", "ledger", "seller_spend", "reputation"].map((t) => prefix + t);
    await sql(`DROP TABLE IF EXISTS ${tables.join(", ")}`, []);
  }, 30_000);
}
