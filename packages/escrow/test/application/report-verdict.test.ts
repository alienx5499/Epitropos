import { describe, expect, spyOn, test } from "bun:test";
import { parseAccountId } from "@epitropos/shared-kernel";
import {
  FakeFeeReader,
  FakePayouts,
  FakeRefundClock,
  FakeReputationMirror,
  FakeStatusReader,
  FixedClock,
  must,
} from "@epitropos/testing";
import { reconcileRefunds } from "../../src/application/reconcile-refunds.ts";
import { retryReputations } from "../../src/application/reputation-writer.ts";
import { settlePass } from "../../src/application/settle-pass.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { run, setup } from "../support/agent.ts";
import { pid, stored, t0 } from "../support/escrows.ts";

const seller = "rates.epitropos.eth";
const payTo = parseAccountId("0.0.7001");
const executed = { executedAt: new Date(t0.getTime() + 180_000), deleted: false, txId: "0.0.1@9" };

// A store whose reputation saves fail while `down` is set.
class FlakyStore extends MemoryEscrowStore {
  down = false;
  override saveReputation(...a: Parameters<MemoryEscrowStore["saveReputation"]>) {
    if (this.down) return Promise.reject(new Error("db down postgres://u:p@db.example"));
    return super.saveReputation(...a);
  }
}

const settleDeps = () => ({
  store: new FlakyStore(),
  refundClock: new FakeRefundClock(),
  payouts: new FakePayouts(),
  clock: new FixedClock(new Date(t0.getTime() + 10_000)),
  retryBaseMs: 0,
  reputationMirror: new FakeReputationMirror(),
});

const refundDeps = () => ({
  store: new FlakyStore(),
  statusReader: new FakeStatusReader(),
  feeReader: new FakeFeeReader(),
  clock: new FixedClock(new Date(t0.getTime() + 200_000)),
});

const repOf = async (store: MemoryEscrowStore) => (await store.reputations([seller])).get(seller);

describe("each final verdict is counted in the store once", () => {
  test("a payout counts a pass, starting from empty, and is mirrored", async () => {
    const deps = settleDeps();
    await stored(deps.store, 1, "passed");
    await settlePass(deps, pid(1), payTo);
    await settlePass(deps, pid(1), payTo);
    expect(await retryReputations(deps)).toBe(0);
    expect((await repOf(deps.store))?.rep).toMatchObject({ passes: 1, fails: 0, cancels: 0 });
    expect(deps.reputationMirror.published.map((p) => p.seller)).toEqual([seller]);
  });

  test("a refund after a fail counts a fail; a late refund counts nothing", async () => {
    const deps = refundDeps();
    await stored(deps.store, 1, "failed");
    await stored(deps.store, 2, "cancelling");
    deps.statusReader.set("0.0.5001", executed);
    deps.statusReader.set("0.0.5002", executed);
    await reconcileRefunds(deps);
    await reconcileRefunds(deps);
    expect((await repOf(deps.store))?.rep).toMatchObject({ passes: 0, fails: 1 });
  });

  test("an agent cancel counts cancelled_by_agent", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    expect((await run(d)).state).toBe("cancelled_by_agent");
    expect((await repOf(d.store))?.rep).toMatchObject({
      cancels: 1,
      lastVerdict: "cancelled_by_agent",
    });
  });
});

describe("a failing reputation store never touches the money path", () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});

  test("the payout is made and booked, and the verdict waits on the retry list", async () => {
    const deps = settleDeps();
    deps.store.down = true;
    await stored(deps.store, 1, "passed");
    expect((await settlePass(deps, pid(1), payTo)).state).toBe("paid_out");
    const kinds = (await deps.store.ledgerPage(null, 10)).rows.map((r) => r.kind);
    expect(kinds).toEqual(expect.arrayContaining(["fee_income", "payout"]));
    expect(String(warn.mock.calls.at(-1)?.[0])).not.toContain("u:p");
    expect(deps.reputationMirror.published).toHaveLength(0);
    expect((await deps.store.listUnreputed(10)).map((e) => e.paymentId)).toEqual([pid(1)]);

    deps.store.down = false;
    expect(await retryReputations(deps)).toBe(1);
    expect(await retryReputations(deps)).toBe(0);
    expect((await repOf(deps.store))?.rep.passes).toBe(1);
  });

  test("a fail during an outage is not lost", async () => {
    const deps = refundDeps();
    deps.store.down = true;
    await stored(deps.store, 1, "failed");
    deps.statusReader.set("0.0.5001", executed);
    expect(await reconcileRefunds(deps)).toBe(1);
    expect(must(await deps.store.get(pid(1))).state).toBe("refunded");
    deps.store.down = false;
    await retryReputations(deps);
    expect((await repOf(deps.store))?.rep.fails).toBe(1);
  });

  test("the agent cancel still refunds the buyer", async () => {
    const d = { ...setup("cancel"), store: new FlakyStore() };
    d.store.down = true;
    await stored(d.store, 1, "clock_running");
    expect((await run(d)).state).toBe("cancelled_by_agent");
    expect(d.payouts.paid).toHaveLength(1);
  });
});
