import { describe, expect, test } from "bun:test";
import { type LedgerEntry, listLedger, MemoryEscrowStore, newEscrow } from "@epitropos/escrow";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { renderToStaticMarkup } from "react-dom/server";
import { LedgerTable } from "../src/components/ledger-table.tsx";
import { ledgerCacheKey, ledgerJson, ledgerViewModel } from "../src/server/ledger-view.ts";

const t0 = new Date("2026-12-06T09:00:00Z");
const row = (n: number, payer: string, kind: LedgerEntry["kind"] = "fee_income"): LedgerEntry => ({
  paymentId: parsePaymentId(`0.0.123@1796210730.${n}`),
  at: new Date(t0.getTime() + n * 1000),
  payer: parseAccountId(payer),
  kind,
  amount: tinybar(kind === "cost" ? 1_000_000n : 30_000_000n),
  txId: `0.0.1@1796210730.${n}`,
});

const rate = { cents: 152728n, hbars: 30000n };

describe("ledger page", () => {
  test("120 rows render one page of 10 and a link to the next page", async () => {
    const store = new MemoryEscrowStore();
    for (let n = 0; n < 120; n++) await store.appendLedger(row(n, "0.0.100"));
    const page = await listLedger({ store, builders: new Set(["0.0.100"]) }, null);
    const vm = ledgerViewModel(page, rate);
    const html = renderToStaticMarkup(<LedgerTable vm={vm} />);
    expect(html.match(/<tr/g)?.length).toBe(11);
    expect(vm.olderHref).toStartWith("/ledger?cursor=");
    expect(vm.newerHref).toBeNull();
    expect(html).toContain('href="/ledger?cursor=');
    expect(html).toContain("Page 1");
    expect(html).not.toContain("Newer");
  });

  test("outside income ignores builder payers and lists only outside accounts", async () => {
    const store = new MemoryEscrowStore();
    await store.appendLedger(row(1, "0.0.100"));
    await store.appendLedger(row(2, "0.0.9001"));
    await store.appendLedger(row(3, "0.0.100", "cost"));
    const vm = ledgerViewModel(
      await listLedger({ store, builders: new Set(["0.0.100"]) }, null),
      rate,
    );
    expect(vm.totals.allIncome).toEqual({ hbar: "0.6", usd: "0.03" });
    expect(vm.totals.outsideIncome).toEqual({ hbar: "0.3", usd: "0.01" });
    expect(vm.totals.net.hbar).toBe("0.59");
    expect(vm.outsidePayers).toEqual(["0.0.9001"]);
    expect(vm.olderHref).toBe(null);
  });

  test("net is income minus Hedera fees minus inference, and receipts add a verify link", async () => {
    const store = new MemoryEscrowStore();
    const r1 = row(1, "0.0.100");
    await store.insertIfAbsent({
      ...newEscrow({ paymentId: r1.paymentId, payer: r1.payer, amount: r1.amount }, "s", t0),
      txs: { receipt: "0xabc" },
    });
    await store.appendLedger(r1);
    await store.appendLedger(row(4, "0.0.100"));
    await store.appendLedger(row(2, "0.0.100", "cost"));
    await store.appendLedger({ ...row(3, "0.0.100", "cost"), kind: "inference_cost" });
    const page = await listLedger({ store, builders: new Set() }, null);
    const vm = ledgerViewModel(page, rate, true);
    expect(vm.totals.inferenceCosts.hbar).toBe("0.01");
    expect(vm.totals.net.hbar).toBe("0.58");
    const html = renderToStaticMarkup(<LedgerTable vm={vm} />);
    // Row 4 settles an escrow with no receipt yet, so it gets no link.
    expect(html.match(/Verify on Bitcoin/g)?.length).toBe(1);
    expect(html).toContain('href="/api/receipt/0.0.123%401796210730.1"');
    expect(renderToStaticMarkup(<LedgerTable vm={ledgerViewModel(page, rate)} />)).not.toContain(
      "Verify on Bitcoin",
    );
  });

  test("page 3 links back to page 2 by its stack and the API reports the same cursors", async () => {
    const store = new MemoryEscrowStore();
    for (let n = 0; n < 25; n++) await store.appendLedger(row(n, "0.0.100"));
    const deps = { store, builders: new Set<string>() };
    const p1 = await listLedger(deps, null);
    const p2 = await listLedger(deps, p1.next);
    const pos = { cursor: p2.next, prev: [p1.next as string] };
    const p3 = await listLedger(deps, pos.cursor);
    const vm = ledgerViewModel(p3, rate, false, pos);
    expect(vm.page).toBe(3);
    expect(vm.olderHref).toBeNull();
    expect(vm.newerHref).toBe(`/ledger?cursor=${encodeURIComponent(p1.next as string)}`);
    expect(renderToStaticMarkup(<LedgerTable vm={vm} />)).toContain("Page 3");
    const json = ledgerJson(p3, pos);
    expect(json).toMatchObject({ page: 3, nextCursor: null, prevCursor: p1.next });
    expect(ledgerJson(p2, { cursor: p1.next, prev: [] }).prevQuery).toBe("");
  });

  test("a net loss shows with a minus sign", async () => {
    const store = new MemoryEscrowStore();
    await store.appendLedger(row(1, "0.0.100", "cost"));
    const vm = ledgerViewModel(await listLedger({ store, builders: new Set() }, null), rate);
    expect(vm.totals.net.hbar).toBe("-0.01");
  });
  test("the size picker links each size to its first page and marks the current one", async () => {
    const store = new MemoryEscrowStore();
    for (let n = 0; n < 30; n++) await store.appendLedger(row(n, "0.0.100"));
    const deps = { store, builders: new Set<string>() };
    const p1 = await listLedger(deps, null, 25);
    const pos = { cursor: p1.next, prev: [], size: 25 as const };
    const p2 = await listLedger(deps, pos.cursor, pos.size);
    const vm = ledgerViewModel(p2, rate, false, pos);
    expect(vm.rows).toHaveLength(5);
    expect(vm.newerHref).toBe("/ledger?size=25");
    expect(vm.sizes.find((s) => s.current)?.size).toBe(25);
    expect(vm.sizes.map((s) => s.href)).toEqual([
      "/ledger?size=5",
      "/ledger",
      "/ledger?size=25",
      "/ledger?size=50",
      "/ledger?size=75",
      "/ledger?size=100",
    ]);
    const html = renderToStaticMarkup(<LedgerTable vm={vm} />);
    expect(html).toMatch(/aria-current="page"[^>]*>25<\/a>/);
    expect(ledgerJson(p1, { cursor: null, prev: [], size: 25 }).nextQuery).toBe(
      `cursor=${encodeURIComponent(p1.next as string)}&size=25`,
    );
  });

  test("the ledger cache keeps each size apart", () => {
    expect(ledgerCacheKey({ cursor: null, prev: [] })).toBe("10|");
    expect(ledgerCacheKey({ cursor: null, prev: [], size: 25 })).toBe("25|");
    expect(ledgerCacheKey({ cursor: "C", prev: ["B"], size: 5 })).toBe("5|C");
    expect(ledgerCacheKey({ cursor: "C", prev: [], size: 5 })).toBe(
      ledgerCacheKey({ cursor: "C", prev: ["B"], size: 5 }),
    );
  });
});

// Reconcile sends Hedera transactions and writes receipts; a page that awaited it would wait for all of it.
test("no page or route awaits a reconcile run during the render", async () => {
  const glob = new Bun.Glob("**/*.{ts,tsx}");
  const root = new URL("../src/app/", import.meta.url).pathname;
  const awaited: string[] = [];
  for await (const f of glob.scan(root)) {
    if (/await\s+reconcile(Now|ThenSettle)\(/.test(await Bun.file(root + f).text()))
      awaited.push(f);
  }
  expect(awaited).toEqual([]);
});
