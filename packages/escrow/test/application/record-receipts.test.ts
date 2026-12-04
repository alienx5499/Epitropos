import { afterAll, afterEach, describe, expect, spyOn, test } from "bun:test";
import { Transient } from "@epitropos/shared-kernel";
import { FakeReceiptLedger, must } from "@epitropos/testing";
import { StaleWrite } from "../../src/application/errors.ts";
import { recordReceipts } from "../../src/application/record-receipts.ts";
import type { Escrow } from "../../src/domain/escrow.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { pid, stored } from "../support/escrows.ts";

const fail = { kind: "fail", reasons: ["stale"] } as const;

// A refunded fail with its check logged: it owes a receipt.
const owed = (store: MemoryEscrowStore, n: number) =>
  stored(store, n, "refunded", {
    verdict: fail,
    txs: { log: `0.0.1@4.${n}`, refund: `0.0.1@9.${n}` },
  });

const setup = () => ({ store: new MemoryEscrowStore(), receiptLedger: new FakeReceiptLedger() });

const warn = spyOn(console, "warn").mockImplementation(() => {});
afterEach(() => warn.mockClear());
afterAll(() => warn.mockRestore());

describe("recordReceipts", () => {
  test("writes every owed receipt in one batch and keeps each tx hash", async () => {
    const deps = setup();
    for (const n of [1, 2]) await owed(deps.store, n);
    await stored(deps.store, 3, "passed", { verdict: { kind: "pass" } });
    expect(await recordReceipts(deps)).toBe(2);
    expect(deps.receiptLedger.batches).toHaveLength(1);
    expect(deps.receiptLedger.batches[0]?.map((r) => r.paymentId)).toEqual([pid(1), pid(2)]);
    expect(must(await deps.store.get(pid(1))).txs.receipt).toBe("0xreceipt1");
    expect(must(await deps.store.get(pid(2))).txs.receipt).toBe("0xreceipt2");
  });

  test("the receipt states the outcome and links the check log and refund", async () => {
    const deps = setup();
    await owed(deps.store, 1);
    await recordReceipts(deps);
    expect(deps.receiptLedger.batches[0]?.[0]).toMatchObject({
      verdict: "fail",
      reasons: ["stale"],
      outcome: "refunded",
      logTx: "0.0.1@4.1",
      settleTx: "0.0.1@9.1",
    });
  });

  test("a second run sends nothing", async () => {
    const deps = setup();
    await owed(deps.store, 1);
    await recordReceipts(deps);
    expect(await recordReceipts(deps)).toBe(0);
    expect(deps.receiptLedger.batches).toHaveLength(1);
  });

  test("a ledger failure changes nothing, warns, and the next run writes it", async () => {
    const deps = setup();
    const before = await owed(deps.store, 1);
    deps.receiptLedger.failNext(new Transient("signet node timed out"));
    expect(await recordReceipts(deps)).toBe(0);
    expect(await deps.store.get(pid(1))).toEqual(before);
    expect(String(warn.mock.calls[0]?.[0])).toContain("receipts failed for 1 escrows");
    expect(await recordReceipts(deps)).toBe(1);
    expect(must(await deps.store.get(pid(1))).txs.receipt).toBe("0xreceipt1");
  });

  test("a receipt the chain already holds is stored as onchain", async () => {
    const deps = setup();
    await owed(deps.store, 1);
    deps.receiptLedger.alreadyOnChain(pid(1));
    expect(await recordReceipts(deps)).toBe(1);
    expect(must(await deps.store.get(pid(1))).txs.receipt).toBe("onchain");
  });

  test("a lost race on one escrow does not stop the others", async () => {
    const deps = setup();
    for (const n of [1, 2]) await owed(deps.store, n);
    const save = deps.store.save.bind(deps.store);
    deps.store.save = async (e: Escrow, v: number) => {
      if (e.paymentId === pid(1)) throw new StaleWrite(e.paymentId);
      return save(e, v);
    };
    expect(await recordReceipts(deps)).toBe(1);
    expect(must(await deps.store.get(pid(2))).txs.receipt).toBe("0xreceipt2");
  });

  test("sends at most `limit` receipts per run", async () => {
    const deps = setup();
    for (const n of [1, 2, 3]) await owed(deps.store, n);
    expect(await recordReceipts(deps, 2)).toBe(2);
    expect(deps.receiptLedger.batches[0]).toHaveLength(2);
  });

  test("touches only the receipt: state, other txs and ledger rows stay", async () => {
    const deps = setup();
    const before = await owed(deps.store, 1);
    await recordReceipts(deps);
    const after = must(await deps.store.get(pid(1)));
    expect(after).toEqual({
      ...before,
      txs: { ...before.txs, receipt: "0xreceipt1" },
      version: before.version + 1,
    });
    expect((await deps.store.ledgerPage(null, 10)).rows).toHaveLength(0);
  });

  test("nothing owed makes no ledger call", async () => {
    const deps = setup();
    expect(await recordReceipts(deps)).toBe(0);
    expect(deps.receiptLedger.batches).toHaveLength(0);
  });
});
