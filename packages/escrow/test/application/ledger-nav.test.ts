import { describe, expect, test } from "bun:test";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import {
  FIRST_PAGE,
  type LedgerPos,
  ledgerNav,
  ledgerQuery,
  parsePrev,
} from "../../src/application/ledger-nav.ts";
import { LEDGER_PAGE, listLedger } from "../../src/application/list-ledger.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";

describe("ledgerNav", () => {
  test("the first page has no Newer link and Older starts a stack", () => {
    const nav = ledgerNav(FIRST_PAGE, "C1");
    expect(nav.page).toBe(1);
    expect(nav.newer).toBeNull();
    expect(nav.older).toEqual({ cursor: "C1", prev: [] });
  });

  test("the last page has no Older link", () => {
    expect(ledgerNav({ cursor: "C1", prev: [] }, null).older).toBeNull();
  });

  test("page 2 goes back to the first page, which has no cursor", () => {
    const nav = ledgerNav({ cursor: "C1", prev: [] }, "C2");
    expect(nav.page).toBe(2);
    expect(nav.newer).toEqual({ cursor: null, prev: [] });
    expect(nav.older).toEqual({ cursor: "C2", prev: ["C1"] });
  });

  test("page 4 steps back to page 3 and forward to page 5", () => {
    const nav = ledgerNav({ cursor: "C3", prev: ["C1", "C2"] }, "C4");
    expect(nav.page).toBe(4);
    expect(nav.newer).toEqual({ cursor: "C2", prev: ["C1"] });
    expect(nav.older).toEqual({ cursor: "C4", prev: ["C1", "C2", "C3"] });
  });

  test("a stack without a cursor is ignored", () => {
    expect(ledgerNav({ cursor: null, prev: ["C1"] }, "C2").older).toEqual({
      cursor: "C2",
      prev: [],
    });
  });
});

describe("ledgerQuery and parsePrev", () => {
  test("a position survives the round trip through the URL", () => {
    const pos: LedgerPos = {
      cursor: "2026-12-06T09:00:00.000Z|0.0.1@1.2|fee_income",
      prev: ["2026-12-06T08:00:00.000Z|0.0.1@1.1|fee_income", "b|c|d"],
    };
    const q = new URLSearchParams(ledgerQuery(pos));
    expect({ cursor: q.get("cursor"), prev: parsePrev(q.get("prev")) }).toEqual({
      cursor: pos.cursor,
      prev: [...pos.prev],
    });
    expect(ledgerQuery(FIRST_PAGE)).toBe("");
  });

  test("the stack from a URL is capped", () => {
    expect(parsePrev(Array.from({ length: 500 }, (_, i) => `c${i}`).join(","))).toHaveLength(200);
    expect(parsePrev(null)).toEqual([]);
    expect(parsePrev(",,")).toEqual([]);
  });
});

describe("walking a real ledger with Older and Newer", () => {
  const seed = async (n: number) => {
    const store = new MemoryEscrowStore();
    for (let i = 0; i < n; i++) {
      await store.appendLedger({
        paymentId: parsePaymentId(`0.0.1@1796210730.${i}`),
        at: new Date(Date.UTC(2026, 11, 6, 9, 0, i)),
        payer: parseAccountId("0.0.100"),
        kind: "fee_income",
        amount: tinybar(1n),
        txId: `0.0.1@1796210730.${i}`,
      });
    }
    return store;
  };
  const open = async (store: MemoryEscrowStore, pos: LedgerPos) => {
    const page = await listLedger({ store, builders: new Set() }, pos.cursor);
    return { ids: page.rows.map((r) => String(r.paymentId)), nav: ledgerNav(pos, page.next) };
  };

  test("forward to the last page and back gives the same pages", async () => {
    const store = await seed(LEDGER_PAGE * 2 + 5);
    const seen: string[][] = [];
    let pos: LedgerPos = FIRST_PAGE;
    for (;;) {
      const { ids, nav } = await open(store, pos);
      seen.push(ids);
      expect(nav.page).toBe(seen.length);
      if (!nav.older) break;
      pos = nav.older;
    }
    expect(seen.map((p) => p.length)).toEqual([LEDGER_PAGE, LEDGER_PAGE, 5]);
    for (let page = seen.length - 1; page >= 1; page--) {
      const { nav } = await open(store, pos);
      if (!nav.newer) throw new Error("expected a Newer link");
      pos = nav.newer;
      expect((await open(store, pos)).ids).toEqual(seen[page - 1] as string[]);
    }
    expect((await open(store, pos)).nav.newer).toBeNull();
  });

  test("a ledger of exactly one page has neither link", async () => {
    const { nav } = await open(await seed(LEDGER_PAGE), FIRST_PAGE);
    expect(nav).toEqual({ page: 1, older: null, newer: null });
  });
});
