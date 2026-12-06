import { describe, expect, test } from "bun:test";
import { Transient, tinybar } from "@epitropos/shared-kernel";
import { must } from "@epitropos/testing";
import { agentCancelMemo } from "../../src/application/agent-cancel.ts";
import { recoverAgentCancels } from "../../src/application/recover-agent-cancels.ts";
import { RECOVER_AFTER_SEC } from "../../src/application/recover-payouts.ts";
import { now, run, setup } from "../support/agent.ts";
import { buyer, pid, stored } from "../support/escrows.ts";

describe("a crash between the schedule delete and the refund", () => {
  const crashed = async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    d.payouts.failNext(new Transient("network down"));
    await expect(run(d)).rejects.toThrow(Transient);
    return d;
  };

  test("leaves agent_cancelling with the delete recorded and nothing refunded", async () => {
    const d = await crashed();
    const e = must(await d.store.get(pid(1)));
    expect(e.state).toBe("agent_cancelling");
    expect(e.txs.cancel).toBe("0.0.1@2.1");
    expect(d.payouts.paid).toHaveLength(0);
  });

  test("recovery waits out any refund that may still land, then finishes it once", async () => {
    const d = await crashed();
    expect(await recoverAgentCancels(d)).toBe(0);
    d.clock.advance(RECOVER_AFTER_SEC * 1000);
    expect(await recoverAgentCancels(d)).toBe(1);
    expect(d.payouts.paid).toEqual([
      { to: buyer, amount: tinybar(500_000_000n), memo: agentCancelMemo(pid(1)) },
    ]);
    const e = must(await d.store.get(pid(1)));
    expect(e.state).toBe("cancelled_by_agent");
    expect(e.txs.refund).toBe("0.0.1@3.1");
    expect((await d.store.ledgerPage(null, 10)).rows.map((r) => r.kind)).toContain("refund");
    expect(await recoverAgentCancels(d)).toBe(0);
    expect(d.payouts.paid).toHaveLength(1);
  });

  test("a refund Hedera already ran is booked from its memo, not sent again", async () => {
    const d = await crashed();
    d.history.set(agentCancelMemo(pid(1)), "0.0.11640687@1796210900.5");
    d.clock.advance(RECOVER_AFTER_SEC * 1000);
    await recoverAgentCancels(d);
    expect(d.payouts.paid).toHaveLength(0);
    const e = must(await d.store.get(pid(1)));
    expect(e.state).toBe("cancelled_by_agent");
    expect(e.txs.refund).toBe("0.0.11640687@1796210900.5");
  });

  test("a stop before the delete landed deletes the schedule first, then refunds", async () => {
    const d = setup();
    await stored(d.store, 1, "agent_cancelling", {
      payoutTriedAt: now,
      txs: { payment: "0.0.123@1796210730.1", schedule: "0.0.1@9.1" },
    });
    d.clock.advance(RECOVER_AFTER_SEC * 1000);
    expect(await recoverAgentCancels(d)).toBe(1);
    expect(d.order).toEqual(["cancel", "pay"]);
    const e = must(await d.store.get(pid(1)));
    expect(e.state).toBe("cancelled_by_agent");
    // The check log entry may have been lost with the crash, so the retry step is asked for it.
    expect(e.logPending).toBe(true);
  });

  test("a schedule that ran on its own means no refund is sent", async () => {
    const d = setup();
    d.refundClock.alreadyExecuted = true;
    await stored(d.store, 1, "agent_cancelling", { payoutTriedAt: now });
    d.clock.advance(RECOVER_AFTER_SEC * 1000);
    await recoverAgentCancels(d);
    expect(d.payouts.paid).toHaveLength(0);
    expect(must(await d.store.get(pid(1))).state).toBe("refunded_late");
  });

  // After expiry Hedera purges the schedule, so a second delete would answer INVALID_SCHEDULE_ID.
  test("a delete that landed but was never saved refunds once, without deleting again", async () => {
    const d = setup();
    await stored(d.store, 1, "agent_cancelling", { payoutTriedAt: now });
    d.statusReader.set("0.0.5001", { executedAt: null, deleted: true, txId: null });
    d.clock.advance(RECOVER_AFTER_SEC * 1000);
    expect(await recoverAgentCancels(d)).toBe(1);
    expect(d.refundClock.cancels).toHaveLength(0);
    expect(d.payouts.paid).toHaveLength(1);
    expect(must(await d.store.get(pid(1))).state).toBe("cancelled_by_agent");
    expect(await recoverAgentCancels(d)).toBe(0);
    expect(d.payouts.paid).toHaveLength(1);
  });

  test("a schedule the mirror shows as executed ends refunded_late with no delete or refund", async () => {
    const d = setup();
    await stored(d.store, 1, "agent_cancelling", { payoutTriedAt: now });
    d.statusReader.set("0.0.5001", {
      executedAt: new Date(now.getTime() + 170_000),
      deleted: false,
      txId: "1796218736.012106881",
    });
    d.clock.advance(RECOVER_AFTER_SEC * 1000);
    await recoverAgentCancels(d);
    expect(d.refundClock.cancels).toHaveLength(0);
    expect(d.payouts.paid).toHaveLength(0);
    expect(must(await d.store.get(pid(1))).state).toBe("refunded_late");
  });

  test("every stuck escrow without a recorded delete shares one mirror status read", async () => {
    const d = setup();
    await stored(d.store, 1, "agent_cancelling", { payoutTriedAt: now });
    await stored(d.store, 2, "agent_cancelling", { payoutTriedAt: now });
    d.clock.advance(RECOVER_AFTER_SEC * 1000);
    expect(await recoverAgentCancels(d)).toBe(2);
    expect(d.statusReader.calls).toEqual([["0.0.5001", "0.0.5002"]]);
  });
});
