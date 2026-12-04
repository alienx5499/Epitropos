import { describe, expect, test } from "bun:test";
import { parseAccountId, Transient } from "@epitropos/shared-kernel";
import {
  FakePayoutHistory,
  FakePayouts,
  FakeStatusReader,
  FixedClock,
  must,
} from "@epitropos/testing";
import { payoutMemo } from "../../src/application/payout.ts";
import { RECOVER_AFTER_SEC, recoverPayouts } from "../../src/application/recover-payouts.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { pid, stored, t0 } from "../support/escrows.ts";

const payTo = parseAccountId("0.0.7001");
const expiry = t0.getTime() + 180_000;

const setup = (secondsAfterExpiry = RECOVER_AFTER_SEC) => ({
  store: new MemoryEscrowStore(),
  statusReader: new FakeStatusReader(),
  history: new FakePayoutHistory(),
  payouts: new FakePayouts(),
  clock: new FixedClock(new Date(expiry + secondsAfterExpiry * 1000)),
});

// Stuck after the schedule delete landed: the payout that should have followed never did.
const stuck = (deps: ReturnType<typeof setup>, n = 1, patch = {}) =>
  stored(deps.store, n, "cancelling", {
    payTo,
    txs: { payment: `0.0.123@1796210730.${n}`, schedule: `0.0.1@9.${n}`, cancel: `0.0.1@2.${n}` },
    ...patch,
  });

describe("recoverPayouts", () => {
  test("pays the seller of an escrow stuck after its refund schedule was deleted", async () => {
    const deps = setup();
    await stuck(deps);
    expect(await recoverPayouts(deps)).toBe(1);
    expect(deps.payouts.paid).toEqual([
      { to: payTo, amount: { minor: 475_000_000n, asset: "HBAR" }, memo: payoutMemo(pid(1)) },
    ]);
    const e = must(await deps.store.get(pid(1)));
    expect(e.state).toBe("paid_out");
    expect(e.txs.payout).toBe("0.0.1@3.1");
    const kinds = (await deps.store.ledgerPage(null, 10)).rows.map((r) => r.kind).sort();
    expect(kinds).toEqual(["fee_income", "payout"]);
  });

  test("waits until any earlier payout attempt can no longer reach consensus", async () => {
    const deps = setup(RECOVER_AFTER_SEC - 1);
    await stuck(deps);
    expect(await recoverPayouts(deps)).toBe(0);
    expect(deps.payouts.paid).toHaveLength(0);
    expect(deps.history.calls).toHaveLength(0);
  });

  test("a payout Hedera already ran is booked from its memo, not sent again", async () => {
    const deps = setup();
    const e = await stuck(deps);
    deps.history.set(payoutMemo(pid(1)), "0.0.11640687@1796210900.5");
    await recoverPayouts(deps);
    expect(deps.payouts.paid).toHaveLength(0);
    expect(deps.history.calls).toEqual([
      {
        memo: payoutMemo(pid(1)),
        to: payTo,
        amount: { minor: 475_000_000n, asset: "HBAR" },
        from: e.createdAt,
        until: new Date(expiry + RECOVER_AFTER_SEC * 1000),
      },
    ]);
    expect(must(await deps.store.get(pid(1))).txs.payout).toBe("0.0.11640687@1796210900.5");
  });

  test("without a cancel tx it pays only once the mirror shows the schedule deleted", async () => {
    const deps = setup();
    await stuck(deps, 1, { txs: { schedule: "0.0.1@9.1" } });
    await stuck(deps, 2, { txs: { schedule: "0.0.1@9.2" } });
    deps.statusReader.set("0.0.5001", { executedAt: null, deleted: true, txId: null });
    deps.statusReader.set("0.0.5002", { executedAt: null, deleted: false, txId: null });
    expect(await recoverPayouts(deps)).toBe(1);
    expect(must(await deps.store.get(pid(1))).state).toBe("paid_out");
    expect(must(await deps.store.get(pid(2))).state).toBe("cancelling");
    expect(deps.statusReader.calls).toEqual([["0.0.5001", "0.0.5002"]]);
  });

  test("a schedule that ran means the buyer got the refund, so the seller is not paid", async () => {
    const deps = setup();
    await stuck(deps, 1, { txs: { schedule: "0.0.1@9.1" } });
    deps.statusReader.set("0.0.5001", { executedAt: new Date(expiry), deleted: false, txId: "x" });
    expect(await recoverPayouts(deps)).toBe(0);
    expect(deps.payouts.paid).toHaveLength(0);
  });

  test("a failed attempt is recorded and not retried for the same wait", async () => {
    const deps = setup();
    await stuck(deps);
    await stuck(deps, 2);
    deps.payouts.failNext(new Transient("network down"));
    // One escrow failing does not stop the others.
    expect(await recoverPayouts(deps)).toBe(1);
    const e = must(await deps.store.get(pid(1)));
    expect(e.state).toBe("cancelling");
    expect(e.payoutTriedAt).toEqual(deps.clock.now());

    expect(await recoverPayouts(deps)).toBe(0);
    deps.clock.advance(RECOVER_AFTER_SEC * 1000);
    expect(await recoverPayouts(deps)).toBe(1);
    expect(deps.payouts.paid).toHaveLength(2);
  });

  test("two recoveries racing over one escrow pay the seller once", async () => {
    const deps = setup();
    await stuck(deps);
    await Promise.all([recoverPayouts(deps), recoverPayouts(deps)]);
    expect(deps.payouts.paid).toHaveLength(1);
  });

  test("an escrow opened before payees were stored is left for a person", async () => {
    const deps = setup();
    await stuck(deps, 1, { payTo: null });
    expect(await recoverPayouts(deps)).toBe(0);
    expect(deps.payouts.paid).toHaveLength(0);
  });
});
