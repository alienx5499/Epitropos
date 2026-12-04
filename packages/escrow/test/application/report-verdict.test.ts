import { describe, expect, spyOn, test } from "bun:test";
import { parseAccountId } from "@epitropos/shared-kernel";
import {
  FakeFeeReader,
  FakePayouts,
  FakeRefundClock,
  FakeReputationWriter,
  FakeStatusReader,
  FixedClock,
  must,
} from "@epitropos/testing";
import { reconcileRefunds } from "../../src/application/reconcile-refunds.ts";
import { settlePass } from "../../src/application/settle-pass.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { run, setup } from "../support/agent.ts";
import { pid, stored, t0 } from "../support/escrows.ts";

const seller = "rates.epitropos.eth";
const payTo = parseAccountId("0.0.7001");
const executed = { executedAt: new Date(t0.getTime() + 180_000), deleted: false, txId: "0.0.1@9" };

const settleDeps = (reputation: FakeReputationWriter) => ({
  store: new MemoryEscrowStore(),
  refundClock: new FakeRefundClock(),
  payouts: new FakePayouts(),
  clock: new FixedClock(new Date(t0.getTime() + 10_000)),
  retryBaseMs: 0,
  reputation,
});

const refundDeps = (reputation: FakeReputationWriter) => ({
  store: new MemoryEscrowStore(),
  statusReader: new FakeStatusReader(),
  feeReader: new FakeFeeReader(),
  clock: new FixedClock(new Date(t0.getTime() + 200_000)),
  reputation,
});

const failing = () => {
  const w = new FakeReputationWriter();
  w.failWith = new Error("store down");
  return w;
};

describe("each final verdict reaches the reputation writer once", () => {
  test("a payout records a pass", async () => {
    const w = new FakeReputationWriter();
    const deps = settleDeps(w);
    await stored(deps.store, 1, "passed");
    await settlePass(deps, pid(1), payTo);
    await settlePass(deps, pid(1), payTo);
    expect(w.recorded).toEqual([{ seller, verdict: "pass" }]);
  });

  test("a refund after a fail records a fail; a late refund records nothing", async () => {
    const w = new FakeReputationWriter();
    const deps = refundDeps(w);
    await stored(deps.store, 1, "failed");
    await stored(deps.store, 2, "cancelling");
    deps.statusReader.set("0.0.5001", executed);
    deps.statusReader.set("0.0.5002", executed);
    await reconcileRefunds(deps);
    await reconcileRefunds(deps);
    expect(w.recorded).toEqual([{ seller, verdict: "fail" }]);
  });

  test("an agent cancel records cancelled_by_agent", async () => {
    const w = new FakeReputationWriter();
    const d = { ...setup("cancel"), reputation: w };
    await stored(d.store, 1, "clock_running");
    expect((await run(d)).state).toBe("cancelled_by_agent");
    expect(w.recorded).toEqual([{ seller, verdict: "cancelled_by_agent" }]);
  });
});

describe("a failing reputation writer never touches the money path", () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});

  test("the payout is still made, saved and booked", async () => {
    const deps = settleDeps(failing());
    await stored(deps.store, 1, "passed");
    expect((await settlePass(deps, pid(1), payTo)).state).toBe("paid_out");
    expect(must(await deps.store.get(pid(1))).state).toBe("paid_out");
    const kinds = (await deps.store.ledgerPage(null, 10)).rows.map((r) => r.kind);
    expect(kinds).toEqual(expect.arrayContaining(["fee_income", "payout"]));
    expect(warn).toHaveBeenCalled();
  });

  test("the refund is still booked", async () => {
    const deps = refundDeps(failing());
    await stored(deps.store, 1, "failed");
    deps.statusReader.set("0.0.5001", executed);
    expect(await reconcileRefunds(deps)).toBe(1);
    expect(must(await deps.store.get(pid(1))).state).toBe("refunded");
  });

  test("the agent cancel still refunds the buyer", async () => {
    const d = { ...setup("cancel"), reputation: failing() };
    await stored(d.store, 1, "clock_running");
    expect((await run(d)).state).toBe("cancelled_by_agent");
    expect(d.payouts.paid).toHaveLength(1);
  });
});
