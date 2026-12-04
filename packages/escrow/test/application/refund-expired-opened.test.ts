import { describe, expect, test } from "bun:test";
import { parseAccountId, Transient } from "@epitropos/shared-kernel";
import {
  FakePayoutHistory,
  FakePayouts,
  FakeScheduleHistory,
  FixedClock,
  must,
} from "@epitropos/testing";
import { refundMemo } from "../../src/application/open-escrow.ts";
import { payoutMemo } from "../../src/application/payout.ts";
import { RECOVER_AFTER_SEC } from "../../src/application/recover-payouts.ts";
import {
  planExpiredOpened,
  refundExpiredOpened,
} from "../../src/application/refund-expired-opened.ts";
import { amend, type Escrow } from "../../src/domain/escrow.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { buyer, pid, stored, t0 } from "../support/escrows.ts";

const expiry = t0.getTime() + 180_000;

// Fails the nth save, as a function that dies right after the refund was sent.
class CrashingStore extends MemoryEscrowStore {
  saves = 0;
  crashAt = 0;
  override async save(e: Escrow, v: number): Promise<void> {
    if (++this.saves === this.crashAt) throw new Error("function stopped");
    return super.save(e, v);
  }
}

const setup = (secondsAfterExpiry = RECOVER_AFTER_SEC) => ({
  store: new CrashingStore(),
  payouts: new FakePayouts(),
  history: new FakePayoutHistory(),
  schedules: new FakeScheduleHistory(),
  clock: new FixedClock(new Date(expiry + secondsAfterExpiry * 1000)),
});

// Opened with its expiry set, then startClock threw before any schedule was made.
const stuck = (deps: ReturnType<typeof setup>, n = 1, patch: Partial<Escrow> = {}) =>
  stored(deps.store, n, "opened", {
    scheduleId: null,
    payTo: parseAccountId("0.0.7001"),
    txs: { payment: `0.0.123@1796210730.${n}` },
    ...patch,
  });

describe("refundExpiredOpened", () => {
  test("refunds an expired opened escrow to its payer once, with the refund memo", async () => {
    const deps = setup();
    const e = await stuck(deps);
    expect(await refundExpiredOpened(deps)).toBe(1);
    expect(deps.payouts.paid).toEqual([{ to: buyer, amount: e.price, memo: refundMemo(e) }]);
    const done = must(await deps.store.get(pid(1)));
    expect(done.state).toBe("refunded_direct");
    expect(done.txs.refund).toBe("0.0.1@3.1");
    expect(deps.schedules.calls[0]?.memo).toBe(refundMemo(e));
    expect(await refundExpiredOpened(deps)).toBe(0);
    expect(deps.payouts.paid).toHaveLength(1);
  });

  test("a rerun after a crash between pay and save books the refund the mirror shows", async () => {
    const deps = setup();
    const e = await stuck(deps);
    deps.store.crashAt = 2;
    expect(await refundExpiredOpened(deps)).toBe(0);
    expect(deps.payouts.paid).toHaveLength(1);
    deps.history.set(refundMemo(e), "0.0.1@3.1");

    expect(await refundExpiredOpened(deps)).toBe(0);
    deps.clock.advance(RECOVER_AFTER_SEC * 1000);
    expect(await refundExpiredOpened(deps)).toBe(1);
    expect(deps.payouts.paid).toHaveLength(1);
    expect(must(await deps.store.get(pid(1))).txs.refund).toBe("0.0.1@3.1");
  });

  test("an unknown outcome keeps the claim; the mirror decides the next try", async () => {
    const deps = setup();
    await stuck(deps);
    deps.payouts.failNext(new Transient("timeout"));
    expect(await refundExpiredOpened(deps)).toBe(0);
    expect(must(await deps.store.get(pid(1))).payoutTriedAt).not.toBe(null);
    expect(await refundExpiredOpened(deps)).toBe(0);
    deps.clock.advance(RECOVER_AFTER_SEC * 1000);
    expect(await refundExpiredOpened(deps)).toBe(1);
    expect(deps.payouts.paid).toHaveLength(1);
  });

  test("skips escrows with a schedule or any tx, here or on the mirror", async () => {
    const deps = setup();
    await stuck(deps, 1, { scheduleId: "0.0.5001" });
    await stuck(deps, 2, { txs: { payment: "p", refund: "0.0.1@3.9" } });
    await stuck(deps, 3, { txs: { payment: "p", payout: "0.0.1@3.8" } });
    const onMirror = await stuck(deps, 4);
    deps.schedules.set(refundMemo(onMirror), "0.0.6004");
    const paid = await stuck(deps, 5);
    deps.history.set(payoutMemo(paid.paymentId), "0.0.1@3.7");
    expect(await refundExpiredOpened(deps)).toBe(0);
    expect(deps.payouts.paid).toHaveLength(0);
    expect((await planExpiredOpened(deps)).map((p) => p.action)).toEqual(["skip", "skip"]);
  });

  test("a row with no recorded expiry is left for a person", async () => {
    const deps = setup();
    await stuck(deps, 1, { expiresAt: null });
    expect(await refundExpiredOpened(deps)).toBe(0);
    expect(deps.payouts.paid).toHaveLength(0);
    expect(await planExpiredOpened(deps)).toMatchObject([
      { action: "skip", reason: "no expiry recorded" },
    ]);
  });

  test("the schedule search runs up to now, so a late schedule is still seen", async () => {
    const deps = setup(3600);
    await stuck(deps);
    await refundExpiredOpened(deps);
    expect(deps.schedules.calls[0]?.until.getTime()).toBe(deps.clock.now().getTime());
  });

  test("a mirror that cannot tell is a skip, never a refund", async () => {
    const deps = setup();
    await stuck(deps);
    deps.schedules.createdWithMemo = async () => {
      throw new Transient("mirror down");
    };
    expect(await refundExpiredOpened(deps)).toBe(0);
    expect(deps.payouts.paid).toHaveLength(0);
  });

  test("leaves escrows before expiry plus the wait, the guard window included", async () => {
    const deps = setup(-10);
    await stuck(deps);
    expect(await refundExpiredOpened(deps)).toBe(0);
    deps.clock.advance((RECOVER_AFTER_SEC + 9) * 1000);
    expect(await refundExpiredOpened(deps)).toBe(0);
    deps.clock.advance(1000);
    expect(await refundExpiredOpened(deps)).toBe(1);
  });

  test("a version conflict skips without paying", async () => {
    const deps = setup();
    await stuck(deps);
    const list = deps.store.listByState.bind(deps.store);
    deps.store.listByState = async (states, limit) => {
      const rows = await list(states, limit);
      const row = must(rows[0]);
      await deps.store.save(amend(row, { logPending: true }), row.version);
      return rows;
    };
    expect(await refundExpiredOpened(deps)).toBe(0);
    expect(deps.payouts.paid).toHaveLength(0);
  });
});
