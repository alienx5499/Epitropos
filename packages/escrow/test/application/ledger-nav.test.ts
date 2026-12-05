import { describe, expect, test } from "bun:test";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import {
  FIRST_PAGE,
  type LedgerPos,
  ledgerNav,
  ledgerQuery,
  PAGE_SIZES,
  parseLedgerPos,
  parsePageSize,
  parsePrev,
  resizedPos,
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
    const page = await listLedger({ store, builders: new Set() }, pos.cursor, pos.size);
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

describe("page size", () => {
  test("only a listed size gets through; anything else is 10", () => {
    for (const s of PAGE_SIZES) expect(parsePageSize(String(s))).toBe(s);
    for (const raw of [null, undefined, "", "7", "1000", "-5", "10.0", " 25", "25abc", "0x19"]) {
      expect(parsePageSize(raw)).toBe(10);
    }
  });

  test("the size travels in the query with the cursor and stack, and is left out at 10", () => {
    expect(ledgerQuery({ cursor: "C2", prev: ["C1"], size: 25 })).toBe("cursor=C2&prev=C1&size=25");
    expect(ledgerQuery({ cursor: null, prev: [], size: 25 })).toBe("size=25");
    expect(ledgerQuery({ cursor: "C2", prev: [], size: 10 })).toBe("cursor=C2");
    const q = new URLSearchParams("cursor=C2&prev=C1&size=75");
    expect(
      parseLedgerPos({ cursor: q.get("cursor"), prev: q.get("prev"), size: q.get("size") }),
    ).toEqual({ cursor: "C2", prev: ["C1"], size: 75 });
  });

  test("changing the size resets to the first page; Older and Newer keep it", () => {
    expect(resizedPos(50)).toEqual({ cursor: null, prev: [], size: 50 });
    const nav = ledgerNav({ cursor: "C2", prev: ["C1"], size: 5 }, "C3");
    expect(nav.older).toEqual({ cursor: "C3", prev: ["C1", "C2"], size: 5 });
    expect(nav.newer).toEqual({ cursor: "C1", prev: [], size: 5 });
  });
});

describe("walking the ledger at every page size", () => {
  test("each size pages forward and back over the same rows", async () => {
    const store = new MemoryEscrowStore();
    const total = 103;
    for (let i = 0; i < total; i++) {
      await store.appendLedger({
        paymentId: parsePaymentId(`0.0.1@1796210730.${i}`),
        at: new Date(Date.UTC(2026, 11, 6, 9, 0, i)),
        payer: parseAccountId("0.0.100"),
        kind: "fee_income",
        amount: tinybar(1n),
        txId: `0.0.1@1796210730.${i}`,
      });
    }
    for (const size of PAGE_SIZES) {
      const pages: string[][] = [];
      let pos: LedgerPos = resizedPos(size);
      for (;;) {
        const page = await listLedger({ store, builders: new Set() }, pos.cursor, pos.size);
        pages.push(page.rows.map((r) => String(r.paymentId)));
        const nav = ledgerNav(pos, page.next);
        expect(nav.page).toBe(pages.length);
        if (!nav.older) break;
        pos = nav.older;
      }
      expect(pages.length).toBe(Math.ceil(total / size));
      expect(pages.flat()).toHaveLength(total);
      expect(new Set(pages.flat()).size).toBe(total);
      const back = ledgerNav(pos, null).newer;
      if (pages.length > 1) {
        if (!back) throw new Error("expected a Newer link");
        const prior = await listLedger({ store, builders: new Set() }, back.cursor, back.size);
        expect(prior.rows.map((r) => String(r.paymentId))).toEqual(pages.at(-2) as string[]);
      }
    }
  });
});
