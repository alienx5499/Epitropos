import { describe, expect, test } from "bun:test";
import type { EscrowView } from "@epitropos/escrow";
import type { OnChainReceipt, ReceiptReader } from "@epitropos/escrow/infrastructure";
import { Transient } from "@epitropos/shared-kernel";
import * as sellers from "../src/app/sellers/page.tsx";
import {
  escrowCache,
  LEDGER_CACHE,
  NO_STORE,
  receiptCache,
  withCache,
} from "../src/server/cache-headers.ts";
import { verifyReceipt } from "../src/server/receipt-verify.ts";

const view = (patch: Partial<EscrowView>) =>
  ({ final: false, receipt: null, ...patch }) as EscrowView;

describe("cache headers", () => {
  test("the ledger is shared for 15 s and served stale for a minute while it refreshes", () => {
    expect(LEDGER_CACHE).toBe("public, s-maxage=15, stale-while-revalidate=60");
  });

  test("an escrow is short while it can still change and long once nothing more will", () => {
    expect(escrowCache(view({ final: false }))).toBe("public, s-maxage=2");
    expect(escrowCache(view({ final: true, receipt: { status: "pending" } }))).toBe(
      "public, s-maxage=2",
    );
    const long = "public, s-maxage=86400, immutable";
    expect(escrowCache(view({ final: true }))).toBe(long);
    expect(
      escrowCache(view({ final: true, receipt: { status: "written", tx: null, contract: "0x1" } })),
    ).toBe(long);
  });

  test("a receipt is long once anchored and short before", () => {
    expect(receiptCache({ anchored: true })).toBe("public, s-maxage=86400, immutable");
    expect(receiptCache({ anchored: false })).toBe("public, s-maxage=60");
  });

  test("withCache replaces the header and keeps status and body", async () => {
    const res = withCache(
      Response.json({ a: 1 }, { status: 402, headers: { "Cache-Control": "public" } }),
      NO_STORE,
    );
    expect(res.status).toBe(402);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ a: 1 });
  });
});

describe("receipt route headers", () => {
  const ID = "0.0.123@1796210730.1";
  const onChain: OnChainReceipt = {
    digest: `0x${"ef".repeat(32)}`,
    decisionHash: `0x${"cd".repeat(32)}`,
    verdict: "cancelled_by_agent",
  };
  const run = (reader: ReceiptReader, contract: string | null = "0x1") =>
    verifyReceipt({ contract, reader, receiptTx: async () => "ab".repeat(32) }, ID);

  test("a found receipt is cached long once anchored", async () => {
    const res = await run({
      read: async () => onChain,
      anchor: async () => ({ btcHeight: 1, btcTimestamp: 2 }),
    });
    expect(res.headers.get("Cache-Control")).toBe("public, s-maxage=86400, immutable");
  });

  test("not found, a chain failure, a bad id and a missing contract are never cached", async () => {
    const down: ReceiptReader = {
      read: async () => {
        throw new Transient("rpc");
      },
      anchor: async () => null,
    };
    const none: ReceiptReader = { read: async () => null, anchor: async () => null };
    const cases = [await run(none), await run(down), await run(none, null)];
    cases.push(
      await verifyReceipt({ contract: "0x1", reader: none, receiptTx: async () => null }, "nope"),
    );
    expect(cases.map((r) => r.headers.get("Cache-Control"))).toEqual(Array(4).fill("no-store"));
  });
});

// The ENS reads sit in the page cache, so a visitor never waits on Sepolia.
test("the sellers page revalidates every 60 s instead of rendering per request", () => {
  expect(sellers.revalidate).toBe(60);
  expect("dynamic" in sellers).toBe(false);
});

// The paid and MCP routes wrap every answer, including errors, so none can be cached.
test("the paid call and MCP routes force no-store", async () => {
  const root = new URL("../src/app/api/", import.meta.url).pathname;
  for (const f of ["call/[name]/route.ts", "mcp/route.ts"]) {
    expect(await Bun.file(root + f).text()).toContain("NO_STORE");
  }
});
