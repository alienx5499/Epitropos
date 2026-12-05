import { describe, expect, test } from "bun:test";
import { type LedgerEntry, MemoryEscrowStore } from "@epitropos/escrow";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { createLedgerData, LEDGER_TTL_MS } from "../src/server/ledger-data.ts";
import { cursorKey, pageKey } from "../src/server/ledger-keys.ts";

const row = (n: number, payer = "0.0.9001"): LedgerEntry => ({
  paymentId: parsePaymentId(`0.0.123@1796210730.${n}`),
  at: new Date(Date.UTC(2026, 11, 6, 9, 0, n)),
  payer: parseAccountId(payer),
  kind: "fee_income",
  amount: tinybar(1n),
  txId: `0.0.1@1796210730.${n}`,
});

const setup = () => {
  const store = new MemoryEscrowStore();
  const clock = { t: 1_000_000 };
  let rateReads = 0;
  const mirror = {
    exchangeRate: async () => ({ cents: BigInt(++rateReads), hbars: 1n }),
    funders: async (accounts: readonly string[]) => new Map(accounts.map((a) => [a, "F"])),
  };
  const data = createLedgerData(
    () => ({ store, builders: new Set(["0.0.100"]), mirror }),
    () => clock.t,
  );
  return { store, clock, data, rateReads: () => rateReads };
};

describe("ledger cache keys", () => {
  test("page keys and cursor keys never meet, and size is part of both", () => {
    expect(pageKey(3, 25)).toBe("page|25|3");
    expect(pageKey(3, 25)).not.toBe(pageKey(3, 10));
    expect(cursorKey("C", 25)).not.toBe(cursorKey("C", 10));
    expect(cursorKey(null, 10)).toBe("cursor|10|");
    expect(cursorKey("1", 10)).not.toBe(pageKey(1, 10));
  });
});

describe("ledger data cache", () => {
  test("a burst shares one load per key, other keys load on their own", async () => {
    const { store, data, rateReads } = setup();
    for (let n = 0; n < 12; n++) await store.appendLedger(row(n));
    const [a, b] = await Promise.all([data.byPage(1, 10), data.byPage(1, 10)]);
    expect(a).toBe(b);
    expect(rateReads()).toBe(1);
    const p2 = await data.byPage(2, 10);
    expect(p2.view.rows).toHaveLength(2);
    expect(p2.rate.cents).toBe(2n);
    expect(a.rate.cents).toBe(1n);
    expect((await data.byPage(1, 5)).view.rows).toHaveLength(5);
  });

  test("the API cache is keyed by cursor and size, apart from page numbers", async () => {
    const { store, data } = setup();
    for (let n = 0; n < 12; n++) await store.appendLedger(row(n));
    const first = await data.byCursor(null, 10);
    expect(await data.byCursor(null, 10)).toBe(first);
    expect(first.rows).toHaveLength(10);
    const second = await data.byCursor(first.next, 10);
    expect(second.rows).toHaveLength(2);
    expect((await data.byCursor(null, 5)).rows).toHaveLength(5);
    expect((await data.byPage(1, 10)).view.rows.map((r) => r.paymentId)).toEqual(
      first.rows.map((r) => r.paymentId),
    );
  });

  test("a settled escrow shows within the TTL, not before it", async () => {
    const { store, clock, data } = setup();
    await store.appendLedger(row(1));
    expect((await data.byPage(1, 10)).view.totals.allIncome.minor).toBe(1n);
    await store.appendLedger(row(2));
    clock.t += LEDGER_TTL_MS - 1;
    expect((await data.byPage(1, 10)).view.totals.allIncome.minor).toBe(1n);
    clock.t += 1;
    const fresh = await data.byPage(1, 10);
    expect(fresh.view.totals.allIncome.minor).toBe(2n);
    expect(fresh.view.rows).toHaveLength(2);
    expect((await data.byCursor(null, 10)).rows).toHaveLength(2);
  });

  test("the TTL is 15 s and the cache stays bounded", async () => {
    expect(LEDGER_TTL_MS).toBe(15_000);
    const { store, data, rateReads } = setup();
    await store.appendLedger(row(1));
    for (let p = 1; p <= 60; p++) await data.byPage(p, 10);
    expect(rateReads()).toBe(60);
    await data.byPage(1, 10);
    expect(rateReads()).toBe(61);
  });
});
