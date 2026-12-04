import { describe, expect, test } from "bun:test";
import { type LedgerEntry, listLedger, MemoryEscrowStore } from "@epitropos/escrow";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { renderToStaticMarkup } from "react-dom/server";
import { LedgerTable } from "../src/components/ledger-table.tsx";
import { ledgerViewModel } from "../src/server/ledger-view.ts";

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
  test("120 rows render one page of 50 and a link to the next page", async () => {
    const store = new MemoryEscrowStore();
    for (let n = 0; n < 120; n++) await store.appendLedger(row(n, "0.0.100"));
    const page = await listLedger({ store, builders: new Set(["0.0.100"]) }, null);
    const vm = ledgerViewModel(page, rate);
    const html = renderToStaticMarkup(<LedgerTable vm={vm} />);
    expect(html.match(/<tr/g)?.length).toBe(51);
    expect(vm.nextHref).toStartWith("/ledger?cursor=");
    expect(html).toContain('href="/ledger?cursor=');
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
    expect(vm.nextHref).toBe(null);
  });

  test("net is income minus Hedera fees minus inference, and receipts add a verify link", async () => {
    const store = new MemoryEscrowStore();
    await store.appendLedger(row(1, "0.0.100"));
    await store.appendLedger(row(2, "0.0.100", "cost"));
    await store.appendLedger({ ...row(3, "0.0.100", "cost"), kind: "inference_cost" });
    const page = await listLedger({ store, builders: new Set() }, null);
    const vm = ledgerViewModel(page, rate, true);
    expect(vm.totals.inferenceCosts.hbar).toBe("0.01");
    expect(vm.totals.net.hbar).toBe("0.28");
    const html = renderToStaticMarkup(<LedgerTable vm={vm} />);
    expect(html.match(/Verify on Bitcoin/g)?.length).toBe(1);
    expect(html).toContain('href="/api/receipt/0.0.123%401796210730.1"');
    expect(renderToStaticMarkup(<LedgerTable vm={ledgerViewModel(page, rate)} />)).not.toContain(
      "Verify on Bitcoin",
    );
  });

  test("a net loss shows with a minus sign", async () => {
    const store = new MemoryEscrowStore();
    await store.appendLedger(row(1, "0.0.100", "cost"));
    const vm = ledgerViewModel(await listLedger({ store, builders: new Set() }, null), rate);
    expect(vm.totals.net.hbar).toBe("-0.01");
  });
});
