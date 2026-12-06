import { describe, expect, test } from "bun:test";
import {
  Permanent,
  parseAccountId,
  parsePaymentId,
  Transient,
  tinybar,
} from "@epitropos/shared-kernel";
import { FakeBalance, FakePayouts, FakeRefundClock, FixedClock, must } from "@epitropos/testing";
import { openEscrow } from "../../src/application/open-escrow.ts";
import type { SettledPayment } from "../../src/application/ports.ts";
import { recoverOpened } from "../../src/application/recover-opened.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { promise } from "../support/promise.ts";

const now = new Date("2026-12-05T09:00:00Z");
const settled: SettledPayment = {
  paymentId: parsePaymentId("0.0.123@1796210730.357446106"),
  payer: parseAccountId("0.0.9001"),
  amount: tinybar(500_000_000n),
  txId: "0.0.123@1796210730.357446106",
};

const setup = (balance = 100_000_000_000n) => {
  const deps = {
    store: new MemoryEscrowStore(),
    refundClock: new FakeRefundClock(),
    payouts: new FakePayouts(),
    balance: new FakeBalance(tinybar(balance)),
    clock: new FixedClock(now),
    retryBaseMs: 0,
  };
  return deps;
};

describe("openEscrow", () => {
  test("starts one refund clock that expires refundAfterSec from now", async () => {
    const deps = setup();
    const e = await openEscrow(deps, settled, promise());
    expect(deps.refundClock.starts).toEqual([
      {
        paymentId: settled.paymentId,
        buyer: settled.payer,
        // A fail costs the buyer nothing: the schedule returns the full price.
        amount: tinybar(500_000_000n),
        expiresAt: new Date(now.getTime() + 180_000),
      },
    ]);
    expect(e.state).toBe("clock_running");
    expect(e.scheduleId).toBe("0.0.1000");
    expect(e.expiresAt).toEqual(new Date(now.getTime() + 180_000));
    expect(e.txs.payment).toBe(settled.txId);
    expect(e.txs.schedule).toBe("0.0.1@1.0");
    expect(e.payTo).toBe(promise().payTo);
    expect(await deps.store.get(settled.paymentId)).toEqual(e);
  });

  test("the same settled payment twice starts the clock once", async () => {
    const deps = setup();
    const a = await openEscrow(deps, settled, promise());
    const b = await openEscrow(deps, settled, promise());
    expect(deps.refundClock.starts).toHaveLength(1);
    expect(b).toEqual(a);
  });

  test("two concurrent opens make one schedule and one stored escrow", async () => {
    const deps = setup();
    const [a, b] = await Promise.all([
      openEscrow(deps, settled, promise()),
      openEscrow(deps, settled, promise()),
    ]);
    expect(deps.refundClock.created).toBe(1);
    expect(deps.refundClock.starts).toHaveLength(1);
    expect([a.state, b.state].sort()).toEqual(["clock_running", "opened"]);
    expect(must(await deps.store.get(settled.paymentId)).state).toBe("clock_running");
  });

  test("three Transient start failures leave the escrow opened and pay nothing", async () => {
    const deps = setup();
    deps.refundClock.failNext(new Transient("BUSY"), 3);
    const e = await openEscrow(deps, settled, promise());
    expect(deps.refundClock.starts).toHaveLength(3);
    expect(deps.payouts.paid).toHaveLength(0);
    expect(e.state).toBe("opened");
    expect(e.expiresAt).toEqual(new Date(now.getTime() + 180_000));
  });

  test("a Permanent start failure refunds directly without retrying", async () => {
    const deps = setup();
    deps.refundClock.failNext(new Permanent("INVALID_SIGNATURE"));
    const e = await openEscrow(deps, settled, promise());
    expect(deps.refundClock.starts).toHaveLength(1);
    expect(e.state).toBe("refunded_direct");
    expect(e.payoutTriedAt).toEqual(now);
    expect(deps.payouts.paid).toEqual([
      { to: settled.payer, amount: settled.amount, memo: `epitropos:refund:${settled.paymentId}` },
    ]);
  });

  test("a balance below price plus the 1 HBAR reserve refunds without a clock", async () => {
    const deps = setup(500_000_000n + 100_000_000n - 1n);
    const e = await openEscrow(deps, settled, promise());
    expect(deps.refundClock.starts).toHaveLength(0);
    expect(deps.payouts.paid).toHaveLength(1);
    expect(e.state).toBe("refunded_direct");
  });

  test("a balance of exactly price plus reserve still starts the clock", async () => {
    const deps = setup(600_000_000n);
    expect((await openEscrow(deps, settled, promise())).state).toBe("clock_running");
  });

  test("a failed direct refund surfaces the error and leaves the escrow opened", async () => {
    const deps = setup(0n);
    deps.payouts.failNext(new Permanent("INSUFFICIENT_PAYER_BALANCE"));
    await expect(openEscrow(deps, settled, promise())).rejects.toThrow(Permanent);
    expect(must(await deps.store.get(settled.paymentId)).state).toBe("opened");
  });
});

describe("recoverOpened", () => {
  const stalled = async () => {
    const deps = setup();
    deps.refundClock.failNext(new Transient("timeout"), 3);
    await openEscrow(deps, settled, promise());
    return deps;
  };

  test("waits out a fresh open, then starts the clock with the expiry from the purchase", async () => {
    const deps = await stalled();
    expect(await recoverOpened(deps)).toBe(0);
    deps.clock.advance(60_000);
    expect(await recoverOpened(deps)).toBe(1);
    const e = must(await deps.store.get(settled.paymentId));
    expect(e.state).toBe("clock_running");
    expect(deps.refundClock.starts.at(-1)?.expiresAt).toEqual(new Date(now.getTime() + 180_000));
    expect(deps.payouts.paid).toHaveLength(0);
    expect(await recoverOpened(deps)).toBe(0);
  });

  test("a retry of the same payment never starts a clock of its own", async () => {
    const deps = await stalled();
    deps.clock.advance(5_000);
    expect((await openEscrow(deps, settled, promise())).state).toBe("opened");
    expect(deps.refundClock.starts).toHaveLength(3);
  });

  test("too close to expiry it leaves the escrow alone rather than guess", async () => {
    const deps = await stalled();
    deps.clock.advance(170_000);
    expect(await recoverOpened(deps)).toBe(0);
    expect(deps.refundClock.starts).toHaveLength(3);
    expect(deps.payouts.paid).toHaveLength(0);
  });

  test("an escrow whose direct refund was tried is never started again", async () => {
    const deps = setup(0n);
    deps.payouts.failNext(new Transient("timeout"));
    await expect(openEscrow(deps, settled, promise())).rejects.toThrow(Transient);
    deps.balance.balance = tinybar(100_000_000_000n);
    deps.clock.advance(60_000);
    expect(await recoverOpened(deps)).toBe(0);
    expect(deps.refundClock.starts).toHaveLength(0);
  });
});
