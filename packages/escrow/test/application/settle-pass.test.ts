import { describe, expect, test } from "bun:test";
import { parseAccountId, Transient } from "@epitropos/shared-kernel";
import { FakePayouts, FakeRefundClock, FixedClock, must } from "@epitropos/testing";
import { settlePass } from "../../src/application/settle-pass.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { buyer, pid, stored, t0 } from "../support/escrows.ts";

const payTo = parseAccountId("0.0.7001");

const setup = (secondsAfterT0 = 10) => {
  const order: string[] = [];
  return {
    order,
    store: new MemoryEscrowStore(),
    refundClock: new FakeRefundClock(order),
    payouts: new FakePayouts(order),
    clock: new FixedClock(new Date(t0.getTime() + secondsAfterT0 * 1000)),
    retryBaseMs: 0,
  };
};

describe("settlePass", () => {
  test("deletes the refund schedule before paying the seller price minus fee", async () => {
    const deps = setup();
    await stored(deps.store, 1, "passed");
    const e = await settlePass(deps, pid(1), payTo);
    expect(deps.order).toEqual(["cancel", "pay"]);
    expect(deps.refundClock.cancels).toEqual(["0.0.5001"]);
    expect(deps.payouts.paid).toEqual([
      {
        to: payTo,
        amount: { minor: 450_000_000n, asset: "HBAR" },
        memo: `epitropos:payout:${pid(1)}`,
      },
    ]);
    expect(e.state).toBe("paid_out");
    expect(e.txs.cancel).toBe("0.0.1@2.1");
    expect(e.txs.payout).toBe("0.0.1@3.1");
    expect(await deps.store.get(pid(1))).toEqual(e);
  });

  test("books the fee as income from the buyer and the seller share as payout", async () => {
    const deps = setup();
    await stored(deps.store, 1, "passed");
    await settlePass(deps, pid(1), payTo);
    const { rows } = await deps.store.ledgerPage(null, 10);
    const byKind = new Map(rows.map((r) => [r.kind, r]));
    expect(must(byKind.get("fee_income")).amount.minor).toBe(50_000_000n);
    expect(must(byKind.get("fee_income")).payer).toBe(buyer);
    expect(must(byKind.get("payout")).amount.minor).toBe(450_000_000n);
  });

  test("an already executed refund means no payout and refunded_late", async () => {
    const deps = setup();
    deps.refundClock.alreadyExecuted = true;
    await stored(deps.store, 1, "passed");
    const e = await settlePass(deps, pid(1), payTo);
    expect(deps.payouts.paid).toHaveLength(0);
    expect(e.state).toBe("refunded_late");
  });

  test("15 s before expiry it does not try to delete and ends refunded_late", async () => {
    const deps = setup(165);
    await stored(deps.store, 1, "passed");
    const e = await settlePass(deps, pid(1), payTo);
    expect(deps.refundClock.cancels).toHaveLength(0);
    expect(deps.payouts.paid).toHaveLength(0);
    expect(e.state).toBe("refunded_late");
  });

  test("an escrow that is not passed is returned untouched", async () => {
    const deps = setup();
    const e = await stored(deps.store, 1, "failed");
    expect(await settlePass(deps, pid(1), payTo)).toEqual(e);
    expect(deps.order).toHaveLength(0);
  });

  test("two settles of one escrow pay the seller once", async () => {
    const deps = setup();
    await stored(deps.store, 1, "passed");
    await Promise.all([settlePass(deps, pid(1), payTo), settlePass(deps, pid(1), payTo)]);
    expect(deps.payouts.paid).toHaveLength(1);
  });

  test("a failed payout leaves the escrow cancelling with the delete recorded", async () => {
    const deps = setup();
    await stored(deps.store, 1, "passed");
    deps.payouts.failNext(new Transient("BUSY"));
    await expect(settlePass(deps, pid(1), payTo)).rejects.toThrow(Transient);
    const e = must(await deps.store.get(pid(1)));
    expect(e.state).toBe("cancelling");
    expect(e.txs.cancel).toBe("0.0.1@2.1");
  });
});
