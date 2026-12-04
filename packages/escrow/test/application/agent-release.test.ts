import { describe, expect, test } from "bun:test";
import { Transient, tinybar } from "@epitropos/shared-kernel";
import {
  FakeCheckLog,
  FakeJudge,
  FakePayoutHistory,
  FakePayouts,
  FakeReferenceRate,
  FakeRefundClock,
  FixedClock,
  must,
} from "@epitropos/testing";
import { agentCancelMemo } from "../../src/application/agent-cancel.ts";
import { askJudge } from "../../src/application/agent-judge.ts";
import { recoverAgentCancels } from "../../src/application/recover-agent-cancels.ts";
import { RECOVER_AFTER_SEC } from "../../src/application/recover-payouts.ts";
import { runCheck } from "../../src/application/run-check.ts";
import type { SellerResponse } from "../../src/domain/check.ts";
import { RELEASE_POLICY } from "../../src/domain/policy.ts";
import { MemoryEscrowStore } from "../../src/infrastructure/store/memory-store.ts";
import { buyer, pid, stored, t0 } from "../support/escrows.ts";
import { promise } from "../support/promise.ts";

const now = new Date(t0.getTime() + 10_000);
const answer: SellerResponse = {
  status: 200,
  latencyMs: 300,
  timedOut: false,
  body: { hbarUsd: "0.0750", asOf: new Date(now.getTime() - 5000).toISOString() },
};

const setup = (verdict: "trust" | "cancel" = "trust", costMicroUsd = 0) => {
  const order: string[] = [];
  return {
    order,
    store: new MemoryEscrowStore(),
    refundClock: new FakeRefundClock(order),
    payouts: new FakePayouts(order),
    checkLog: new FakeCheckLog(),
    history: new FakePayoutHistory(),
    clock: new FixedClock(now),
    retryBaseMs: 0,
    judge: new FakeJudge(verdict, costMicroUsd),
    rate: new FakeReferenceRate(),
  };
};
type Setup = ReturnType<typeof setup>;
const withAgent = (d: Setup) => ({
  ...d,
  agent: { judge: d.judge, rate: d.rate, policy: RELEASE_POLICY },
});

const run = (d: Setup, n = 1) => runCheck(withAgent(d), pid(n), promise(), answer);

describe("the judge cancels a suspicious payment", () => {
  test("deletes the schedule, then refunds the buyer in full with a clear memo", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    const e = await run(d);
    expect(d.order).toEqual(["cancel", "pay"]);
    expect(d.payouts.paid).toEqual([
      { to: buyer, amount: tinybar(500_000_000n), memo: agentCancelMemo(pid(1)) },
    ]);
    expect(e.state).toBe("cancelled_by_agent");
    expect(e.txs.cancel).toBe("0.0.1@2.1");
    expect(e.txs.refund).toBe("0.0.1@3.1");
    expect(e.decision?.verdict).toBe("cancel");
  });

  test("books the refund and the inference cost, and no fee income", async () => {
    const d = setup("cancel", 10_000);
    await stored(d.store, 1, "clock_running");
    await run(d);
    const rows = (await d.store.ledgerPage(null, 10)).rows;
    const byKind = new Map(rows.map((r) => [r.kind, r]));
    expect([...byKind.keys()].sort()).toEqual(["inference_cost", "refund"]);
    expect(must(byKind.get("refund")).amount.minor).toBe(500_000_000n);
    // One cent at 5 cents per HBAR is 0.2 HBAR.
    expect(must(byKind.get("inference_cost")).amount.minor).toBe(20_000_000n);
    const totals = await d.store.ledgerTotals(new Set());
    expect(totals.net.minor).toBe(-20_000_000n);
  });

  test("writes the decision, its hash and both tx ids to the check log", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    const e = await run(d);
    const entry = must(d.checkLog.entries[0]);
    expect(d.checkLog.entries).toHaveLength(1);
    expect(entry.verdict).toBe("pass");
    expect(entry.fee.minor).toBe(0n);
    expect(entry.agent).toMatchObject({
      cancelTx: "0.0.1@2.1",
      refundTx: "0.0.1@3.1",
      decision: { verdict: "cancel", model: "fake-model" },
    });
    expect(entry.agent?.decisionHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(e.txs.log).toBe("0.0.1@4.1");
  });

  test("the judge is shown the promise terms, the answer and the reference rate", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    await run(d);
    const seen = must(d.judge.seen[0]);
    expect(seen.terms.seller).toBe("rates.epitropos.eth");
    expect((seen.answer as { promised: unknown }).promised).toEqual(answer.body);
    expect(seen.reference.source).toBe("fake-rate");
  });

  test("two cancels of one escrow refund the buyer once", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    await Promise.allSettled([run(d), run(d)]);
    expect(d.payouts.paid).toHaveLength(1);
  });

  test("a schedule that already ran means the buyer was refunded, so nothing is sent", async () => {
    const d = setup("cancel");
    d.refundClock.alreadyExecuted = true;
    await stored(d.store, 1, "clock_running");
    const e = await run(d);
    expect(d.payouts.paid).toHaveLength(0);
    expect(e.state).toBe("refunded_late");
  });
});

describe("the judge trusts or is unavailable", () => {
  test("a trusted answer pays the seller and logs the decision without tx ids", async () => {
    const d = setup("trust", 5_000);
    await stored(d.store, 1, "clock_running");
    const e = await run(d);
    expect(d.order).toEqual(["cancel", "pay"]);
    expect(e.state).toBe("paid_out");
    expect(must(d.checkLog.entries[0]).agent).toMatchObject({
      cancelTx: null,
      refundTx: null,
      decision: { verdict: "trust" },
    });
    const kinds = (await d.store.ledgerPage(null, 10)).rows.map((r) => r.kind).sort();
    expect(kinds).toEqual(["fee_income", "inference_cost", "payout"]);
  });

  test("a judge that throws leaves the deterministic path and costs nothing", async () => {
    const d = setup("cancel");
    d.judge.failWith = new Error("boom");
    await stored(d.store, 1, "clock_running");
    const e = await run(d);
    expect(e.state).toBe("paid_out");
    expect(e.decision).toMatchObject({ verdict: "trust", reason: "judge unavailable" });
    expect((await d.store.ledgerPage(null, 10)).rows.map((r) => r.kind)).not.toContain(
      "inference_cost",
    );
  });

  test("a reference rate that is down also means trust, and the judge is not asked", async () => {
    const d = setup("cancel");
    d.rate.failWith = new Error("rate api down");
    await stored(d.store, 1, "clock_running");
    const e = await run(d);
    expect(e.state).toBe("paid_out");
    expect(d.judge.seen).toHaveLength(0);
  });

  test("a failed answer never reaches the judge", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    const stale = { ...answer, body: { hbarUsd: "0.0750", asOf: "2020-01-01T00:00:00Z" } };
    const e = await runCheck(withAgent(d), pid(1), promise(), stale);
    expect(e.state).toBe("failed");
    expect(d.judge.seen).toHaveLength(0);
  });

  test("a cancel decided too close to expiry is rejected and the escrow follows the old path", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    d.clock.advance(165_000);
    const fresh = { ...answer, body: { hbarUsd: "0.0750", asOf: d.clock.now().toISOString() } };
    const e = await runCheck(withAgent(d), pid(1), promise(), fresh);
    expect(d.payouts.paid).toHaveLength(0);
    expect(e.state).toBe("refunded_late");
    expect(e.decision).toBe(null);
  });

  test("without agent deps the escrow settles exactly as before", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    const e = await runCheck(d, pid(1), promise(), answer);
    expect(e.state).toBe("paid_out");
    expect(d.judge.seen).toHaveLength(0);
  });
});

describe("what the judge is shown", () => {
  test("a padded answer still shows the promised fields to the judge", async () => {
    const d = setup("trust");
    await stored(d.store, 1, "clock_running");
    const padded = {
      ...answer,
      body: { aaa: "x".repeat(100_000), ...(answer.body as object) },
    };
    await runCheck(withAgent(d), pid(1), promise(), padded);
    const seen = must(d.judge.seen[0]);
    expect(JSON.stringify(seen).length).toBeLessThan(2000);
    expect((seen.answer as { promised: Record<string, unknown> }).promised.hbarUsd).toBe("0.0750");
  });

  test("an answer missing a promised field is not trusted and the model is not asked", async () => {
    const d = setup("trust");
    const decision = await askJudge(
      withAgent(d).agent,
      promise(),
      { asOf: "2026-12-07T01:00:00Z" },
      now,
    );
    expect(decision).toMatchObject({ verdict: "cancel", model: "none", costMicroUsd: 0 });
    expect(decision.reason).toContain("hbarUsd");
    expect(d.judge.seen).toHaveLength(0);
  });
});

describe("a payment above the approval threshold", () => {
  test("is never auto-paid: it waits as awaiting_approval with its refund schedule intact", async () => {
    const d = setup("trust");
    await stored(d.store, 1, "clock_running", {
      price: tinybar(RELEASE_POLICY.approvalThreshold.minor + 1n),
    });
    const e = await run(d);
    expect(e.state).toBe("awaiting_approval");
    expect(d.order).toHaveLength(0);
    expect(d.payouts.paid).toHaveLength(0);
    expect(must(await d.store.get(pid(1))).state).toBe("awaiting_approval");
  });

  test("two passes racing for a seller's cap: one is paid, the other is held", async () => {
    const d = setup("trust");
    const full = withAgent(d);
    // Room for one 5 HBAR payment but not two.
    full.agent.policy = { ...RELEASE_POLICY, sellerCap: tinybar(600_000_000n) };
    await stored(d.store, 1, "clock_running");
    await stored(d.store, 2, "clock_running");
    const [a, b] = await Promise.all([
      runCheck(full, pid(1), promise(), answer),
      runCheck(full, pid(2), promise(), answer),
    ]);
    expect([a.state, b.state].sort()).toEqual(["awaiting_approval", "paid_out"]);
    expect(d.payouts.paid).toHaveLength(1);
  });

  test("a held escrow keeps its refund schedule untouched", async () => {
    const d = setup("trust");
    const full = withAgent(d);
    full.agent.policy = { ...RELEASE_POLICY, sellerCap: tinybar(100n) };
    await stored(d.store, 1, "clock_running");
    const e = await runCheck(full, pid(1), promise(), answer);
    expect(e.state).toBe("awaiting_approval");
    expect(d.refundClock.cancels).toHaveLength(0);
  });

  test("a cancel still wins over a hold", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running", {
      price: tinybar(RELEASE_POLICY.approvalThreshold.minor + 1n),
    });
    expect((await run(d)).state).toBe("cancelled_by_agent");
  });
});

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
});
