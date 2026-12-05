import { describe, expect, test } from "bun:test";
import { tinybar } from "@epitropos/shared-kernel";
import { must } from "@epitropos/testing";
import { agentCancelMemo } from "../../src/application/agent-cancel.ts";
import { askJudge } from "../../src/application/agent-judge.ts";
import { releasePass } from "../../src/application/release-pass.ts";
import { runCheck } from "../../src/application/run-check.ts";
import { RELEASE_POLICY } from "../../src/domain/policy.ts";
import { answer, now, run, setup, withAgent } from "../support/agent.ts";
import { buyer, pid, stored } from "../support/escrows.ts";
import { promise } from "../support/promise.ts";

describe("the judge cancels a suspicious payment", () => {
  test("deletes the schedule, then refunds the buyer the price less the check fee with a clear memo", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    const e = await run(d);
    expect(d.order).toEqual(["cancel", "pay"]);
    expect(d.payouts.paid).toEqual([
      { to: buyer, amount: tinybar(475_000_000n), memo: agentCancelMemo(pid(1)) },
    ]);
    expect(e.state).toBe("cancelled_by_agent");
    expect(e.txs.cancel).toBe("0.0.1@2.1");
    expect(e.txs.refund).toBe("0.0.1@3.1");
    expect(e.decision?.verdict).toBe("cancel");
  });

  test("books the check fee, the refund and the inference cost", async () => {
    const d = setup("cancel", 10_000);
    await stored(d.store, 1, "clock_running");
    await run(d);
    const rows = (await d.store.ledgerPage(null, 10)).rows;
    const byKind = new Map(rows.map((r) => [r.kind, r]));
    expect([...byKind.keys()].sort()).toEqual(["fee_income", "inference_cost", "refund"]);
    expect(must(byKind.get("fee_income")).amount.minor).toBe(25_000_000n);
    expect(must(byKind.get("refund")).amount.minor).toBe(475_000_000n);
    // One cent at 5 cents per HBAR is 0.2 HBAR.
    expect(must(byKind.get("inference_cost")).amount.minor).toBe(20_000_000n);
    const totals = await d.store.ledgerTotals(new Set());
    // The 0.25 HBAR fee covers the 0.2 HBAR the judge cost.
    expect(totals.net.minor).toBe(5_000_000n);
  });

  test("writes the decision, its hash and both tx ids to the check log", async () => {
    const d = setup("cancel");
    await stored(d.store, 1, "clock_running");
    const e = await run(d);
    const entry = must(d.checkLog.entries[0]);
    expect(d.checkLog.entries).toHaveLength(1);
    expect(entry.verdict).toBe("pass");
    expect(entry.fee.minor).toBe(25_000_000n);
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
    full.policy = { ...RELEASE_POLICY, sellerCap: tinybar(600_000_000n) };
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
    full.policy = { ...RELEASE_POLICY, sellerCap: tinybar(100n) };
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

describe("an escrow that moved while the judge was thinking", () => {
  test("is returned as it is, never moved again", async () => {
    const d = setup("trust");
    const late = await stored(d.store, 1, "refunded_late", {
      price: tinybar(RELEASE_POLICY.approvalThreshold.minor + 1n),
    });
    expect(await releasePass(withAgent(d), late, promise())).toEqual(late);
    expect(d.order).toHaveLength(0);
  });
});
