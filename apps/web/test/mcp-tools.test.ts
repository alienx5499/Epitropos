import { describe, expect, test } from "bun:test";
import {
  amend,
  MemoryEscrowStore,
  newEscrow,
  type PromiseParse,
  parsePromise,
} from "@epitropos/escrow";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { FakePromiseDirectory } from "@epitropos/testing";
import {
  getEscrowTool,
  ledgerTotals,
  type McpToolDeps,
  quoteCall,
  readPromise,
} from "../src/server/mcp-tools.ts";

const NAME = "rates.epitropos.eth";
const PAY_ID = parsePaymentId("0.0.8001@1764900000.123456789");

const good: PromiseParse = parsePromise(NAME, {
  context: null,
  endpoint: "https://rates.example/rate",
  promise: JSON.stringify({
    v: 1,
    payTo: "0.0.7001",
    asset: "0.0.0",
    price: "500000000",
    fields: ["hbarUsd", "asOf"],
    freshField: "asOf",
    maxAgeSec: 60,
    maxLatencyMs: 2000,
    refundAfterSec: 180,
  }),
});

const deps = (store = new MemoryEscrowStore()): McpToolDeps => ({
  directory: new FakePromiseDirectory(
    new Map([
      [NAME, good],
      [
        "bad.epitropos.eth",
        { ok: false, reason: "bad_json", detail: "promise record is not JSON" },
      ],
    ]),
  ),
  store,
  builders: new Set(["0.0.9001"]),
  receiptContract: null,
  origin: "https://epitropos.example",
});

describe("read_promise", () => {
  test("returns the parsed terms with money as strings", async () => {
    const r = await readPromise(deps(), NAME);
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({
      name: NAME,
      endpoint: "https://rates.example/rate",
      payTo: "0.0.7001",
      price: "500000000",
      asset: "HBAR",
      refundAfterSec: 180,
    });
  });

  test("returns the fixed failure reason for a broken record", async () => {
    const r = await readPromise(deps(), "bad.epitropos.eth");
    expect(r).toEqual({
      ok: false,
      data: {
        error: "promise_invalid",
        reason: "bad_json",
        detail: "promise record is not JSON",
      },
    });
  });

  test("an unknown name is a missing record", async () => {
    const r = await readPromise(deps(), "none.epitropos.eth");
    expect(r.ok).toBe(false);
    expect(r.data.reason).toBe("missing_record");
  });
});

describe("quote_call", () => {
  test("points at the paid call route of this deployment", async () => {
    const r = await quoteCall(deps(), NAME);
    expect(r.ok).toBe(true);
    expect(r.data.payUrl).toBe(`https://epitropos.example/api/call/${NAME}`);
    expect(r.data.price).toBe("500000000");
    expect(r.data.priceText).toBe("5 HBAR");
    expect(String(r.data.note)).toContain("x402 client");
  });

  test("refuses a seller without a valid promise", async () => {
    expect((await quoteCall(deps(), "bad.epitropos.eth")).ok).toBe(false);
  });
});

describe("get_escrow", () => {
  test("refuses an id that is not a transaction id", async () => {
    const r = await getEscrowTool(deps(), "../../etc");
    expect(r).toEqual({
      ok: false,
      data: { error: "bad_id", detail: "expected a Hedera transaction id" },
    });
  });

  test("an unknown id is reported as such", async () => {
    expect((await getEscrowTool(deps(), PAY_ID)).data).toEqual({ error: "unknown_escrow" });
  });

  test("returns the view with HashScan links", async () => {
    const store = new MemoryEscrowStore();
    const e = newEscrow(
      { paymentId: PAY_ID, payer: parseAccountId("0.0.8001"), amount: tinybar(500000000n) },
      NAME,
      new Date("2026-12-05T09:00:00Z"),
    );
    await store.insertIfAbsent(e);
    await store.save(amend(e, { txs: { payment: PAY_ID } }), 0);
    const r = await getEscrowTool(deps(store), PAY_ID);
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({ paymentId: PAY_ID, state: "opened", seller: NAME });
    expect(r.data.links).toEqual({
      txs: { payment: "https://hashscan.io/testnet/transaction/0.0.8001-1764900000-123456789" },
      schedule: null,
      receipt: null,
    });
  });
});

describe("ledger_totals", () => {
  test("splits outside income from the builders' own payments", async () => {
    const store = new MemoryEscrowStore();
    const row = (payer: string, kind: "fee_income" | "cost", minor: bigint, n: number) =>
      store.appendLedger({
        paymentId: parsePaymentId(`${payer}@1764900000.${n}`),
        at: new Date("2026-12-05T09:00:00Z"),
        payer: parseAccountId(payer),
        kind,
        amount: tinybar(minor),
        txId: `${payer}@1764900000.${n}`,
      });
    await row("0.0.9001", "fee_income", 10_000_000n, 1);
    await row("0.0.5555", "fee_income", 30_000_000n, 2);
    await row("0.0.9001", "cost", 5_000_000n, 3);
    const r = await ledgerTotals(deps(store));
    expect(r.ok).toBe(true);
    expect(r.data).toMatchObject({
      income: "40000000",
      costs: "5000000",
      net: "35000000",
      outsideIncome: "30000000",
      outsidePayers: ["0.0.5555"],
      outsidePayerCount: 1,
    });
  });
});
