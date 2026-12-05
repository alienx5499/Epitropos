import { describe, expect, test } from "bun:test";
import { tinybar } from "@epitropos/shared-kernel";
import { FakeFeeReader, FakeStatusReader, FixedClock, must } from "@epitropos/testing";
import { reconcileRefunds } from "../../src/application/reconcile-refunds.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { pid, stored, t0 } from "../support/escrows.ts";

const executed = {
  executedAt: new Date(t0.getTime() + 180_000),
  deleted: false,
  txId: "1796218736.012106881",
};
const waiting = { executedAt: null, deleted: false, txId: null };

const setup = () => ({
  store: new MemoryEscrowStore(),
  statusReader: new FakeStatusReader(),
  feeReader: new FakeFeeReader(),
  clock: new FixedClock(new Date(t0.getTime() + 200_000)),
});

describe("reconcileRefunds", () => {
  test("three failed escrows take one status call and executed ones become refunded", async () => {
    const deps = setup();
    for (const n of [1, 2, 3]) await stored(deps.store, n, "failed");
    deps.statusReader.set("0.0.5001", executed);
    deps.statusReader.set("0.0.5002", waiting);
    deps.statusReader.set("0.0.5003", executed);
    expect(await reconcileRefunds(deps)).toBe(2);
    expect(deps.statusReader.calls).toEqual([["0.0.5001", "0.0.5002", "0.0.5003"]]);
    expect(must(await deps.store.get(pid(1))).state).toBe("refunded");
    expect(must(await deps.store.get(pid(1))).txs.refund).toBe(executed.txId);
    expect(must(await deps.store.get(pid(2))).state).toBe("failed");
    const { rows } = await deps.store.ledgerPage(null, 10);
    // Each refund that came from the check also books the fee Epitropos kept.
    expect(rows.map((r) => [r.kind, r.paymentId, r.amount.minor])).toEqual([
      ["refund", pid(3), 475_000_000n],
      ["fee_income", pid(3), 25_000_000n],
      ["refund", pid(1), 475_000_000n],
      ["fee_income", pid(1), 25_000_000n],
    ]);
  });

  test("a passed escrow whose refund already ran becomes refunded_late", async () => {
    const deps = setup();
    await stored(deps.store, 1, "cancelling");
    deps.statusReader.set("0.0.5001", executed);
    await reconcileRefunds(deps);
    expect(must(await deps.store.get(pid(1))).state).toBe("refunded_late");
  });

  test("a clock_running escrow whose schedule ran on its own becomes refunded_late", async () => {
    const deps = setup();
    await stored(deps.store, 1, "clock_running");
    await stored(deps.store, 2, "clock_running");
    deps.statusReader.set("0.0.5001", executed);
    deps.statusReader.set("0.0.5002", waiting);
    expect(await reconcileRefunds(deps)).toBe(1);
    const e = must(await deps.store.get(pid(1)));
    expect(e.state).toBe("refunded_late");
    expect(e.txs.refund).toBe(executed.txId);
    expect(must(await deps.store.get(pid(2))).state).toBe("clock_running");
    expect((await deps.store.ledgerPage(null, 10)).rows.map((r) => r.kind).sort()).toEqual([
      "fee_income",
      "refund",
    ]);
  });

  test("nothing open makes no status call", async () => {
    const deps = setup();
    expect(await reconcileRefunds(deps)).toBe(0);
    expect(deps.statusReader.calls).toHaveLength(0);
  });

  test("a final escrow gets one cost row from the mirror fees of its transactions", async () => {
    const deps = setup();
    await stored(deps.store, 1, "paid_out", {
      txs: {
        payment: "0.0.9@1.1",
        schedule: "0.0.1@1.2",
        cancel: "0.0.1@1.3",
        payout: "0.0.1@1.4",
        log: "0.0.1@1.5",
      },
    });
    deps.feeReader.set("0.0.1@1.2", tinybar(1_000_000n));
    deps.feeReader.set("0.0.1@1.3", tinybar(100_000n));
    deps.feeReader.set("0.0.1@1.4", tinybar(10_000n));
    deps.feeReader.set("0.0.1@1.5", tinybar(80_000n));
    await reconcileRefunds(deps);
    // The buyer pays for the payment transaction, so only the escrow's own transactions are costs.
    expect(deps.feeReader.calls).toEqual([["0.0.1@1.2", "0.0.1@1.3", "0.0.1@1.4", "0.0.1@1.5"]]);
    const { rows } = await deps.store.ledgerPage(null, 10);
    expect(rows).toHaveLength(1);
    expect(must(rows[0]).kind).toBe("cost");
    expect(must(rows[0]).amount.minor).toBe(1_190_000n);
    expect(must(await deps.store.get(pid(1))).costed).toBe(true);
  });

  test("a receipt written on another chain is not a Hedera cost", async () => {
    const deps = setup();
    await stored(deps.store, 1, "refunded_direct", {
      txs: { refund: "0.0.1@1.3", receipt: "0xabc" },
    });
    deps.feeReader.set("0.0.1@1.3", tinybar(10_000n));
    await reconcileRefunds(deps);
    expect(deps.feeReader.calls).toEqual([["0.0.1@1.3"]]);
    expect(must(await deps.store.get(pid(1))).costed).toBe(true);
  });

  test("an escrow with a fee the mirror has not indexed yet waits for the next run", async () => {
    const deps = setup();
    await stored(deps.store, 1, "refunded_direct", {
      txs: { schedule: "0.0.1@1.2", refund: "0.0.1@1.3" },
    });
    deps.feeReader.set("0.0.1@1.2", tinybar(1_000_000n));
    await reconcileRefunds(deps);
    expect((await deps.store.ledgerPage(null, 10)).rows).toHaveLength(0);
    expect(must(await deps.store.get(pid(1))).costed).toBe(false);
  });

  test("a refunded_late escrow without its refund tx picks it up before costing", async () => {
    const deps = setup();
    await stored(deps.store, 1, "refunded_late", { txs: { schedule: "0.0.1@1.2" } });
    deps.statusReader.set("0.0.5001", executed);
    deps.feeReader.set("0.0.1@1.2", tinybar(1_000_000n));
    deps.feeReader.set(executed.txId, tinybar(10_000n));
    await reconcileRefunds(deps);
    const e = must(await deps.store.get(pid(1)));
    expect(e.txs.refund).toBe(executed.txId);
    const kinds = (await deps.store.ledgerPage(null, 10)).rows.map((r) => r.kind).sort();
    expect(kinds).toEqual(["cost", "fee_income", "refund"]);
  });

  test("one cost booking that fails does not stop the others, and the error still surfaces", async () => {
    const deps = setup();
    for (const n of [1, 2]) {
      await stored(deps.store, n, "paid_out", {
        txs: { payment: `0.0.9@${n}.1`, schedule: `0.0.1@${n}.2` },
      });
      deps.feeReader.set(`0.0.1@${n}.2`, tinybar(1_000_000n));
    }
    const append = deps.store.appendLedger.bind(deps.store);
    deps.store.appendLedger = (r) =>
      r.paymentId === pid(1) ? Promise.reject(new Error("db down")) : append(r);
    await expect(reconcileRefunds(deps)).rejects.toThrow("db down");
    const { rows } = await deps.store.ledgerPage(null, 10);
    expect(rows.map((r) => [r.kind, r.paymentId])).toEqual([["cost", pid(2)]]);
  });
});
