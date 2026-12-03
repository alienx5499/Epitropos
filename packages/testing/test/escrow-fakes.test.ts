import { describe, expect, test } from "bun:test";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import {
  FakeBalance,
  FakeCheckLog,
  FakePayouts,
  FakePromiseDirectory,
  FakeRefundClock,
  FakeSeller,
  FixedClock,
  must,
} from "../src/index.ts";

const pid = parsePaymentId("0.0.123@1796210730.1");
const buyer = parseAccountId("0.0.9001");
const start = { paymentId: pid, buyer, amount: tinybar(1n), expiresAt: new Date(0) };

describe("FakeRefundClock", () => {
  test("start is idempotent per payment and records one call", async () => {
    const clock = new FakeRefundClock();
    const a = await clock.start(start);
    const b = await clock.start(start);
    expect(b).toEqual(a);
    expect(clock.starts).toHaveLength(2);
    expect(clock.created).toBe(1);
  });

  test("cancel can be told the schedule already ran", async () => {
    const clock = new FakeRefundClock();
    expect(await clock.cancel("0.0.1")).toMatchObject({ result: "cancelled" });
    clock.alreadyExecuted = true;
    expect(await clock.cancel("0.0.1")).toEqual({ result: "already_executed" });
  });

  test("failNext fails that many starts, then recovers", async () => {
    const clock = new FakeRefundClock();
    clock.failNext(new Error("busy"), 2);
    await expect(clock.start(start)).rejects.toThrow("busy");
    await expect(clock.start(start)).rejects.toThrow("busy");
    expect((await clock.start(start)).scheduleId).toMatch(/^0\.0\./);
  });

  test("calls land in a shared order log", async () => {
    const order: string[] = [];
    const clock = new FakeRefundClock(order);
    const payouts = new FakePayouts(order);
    await clock.cancel("0.0.1");
    await payouts.pay({ to: buyer, amount: tinybar(1n), memo: "m" });
    expect(order).toEqual(["cancel", "pay"]);
  });
});

describe("other fakes", () => {
  test("FakePayouts records what it paid", async () => {
    const payouts = new FakePayouts();
    await payouts.pay({ to: buyer, amount: tinybar(5n), memo: "epitropos:payout:x" });
    expect(must(payouts.paid[0]).memo).toBe("epitropos:payout:x");
  });

  test("FakeCheckLog numbers messages and can fail", async () => {
    const log = new FakeCheckLog();
    const entry = {
      paymentId: pid,
      seller: "a.eth",
      verdict: "pass" as const,
      reasons: [],
      latencyMs: 1,
      ageSec: null,
      price: tinybar(1n),
      fee: tinybar(0n),
      scheduleId: null,
      at: new Date(0),
    };
    expect((await log.append(entry)).sequence).toBe(1);
    log.failNext(new Error("hcs down"));
    await expect(log.append(entry)).rejects.toThrow("hcs down");
    expect((await log.append(entry)).sequence).toBe(2);
  });

  test("FakeSeller waits its delay before answering", async () => {
    const seller = new FakeSeller({ status: 200, latencyMs: 30, body: {}, timedOut: false }, 30);
    const t = performance.now();
    await seller.call(new URL("https://x.example"), 1000);
    expect(performance.now() - t).toBeGreaterThanOrEqual(25);
    expect(seller.calls).toHaveLength(1);
  });

  test("FakePromiseDirectory answers known names and reports others missing", async () => {
    const dir = new FakePromiseDirectory(new Map());
    const out = await dir.lookup(["nope.eth"]);
    expect(out.get("nope.eth")).toMatchObject({ ok: false, reason: "missing_record" });
  });

  test("FakeBalance returns the amount it was given", async () => {
    expect((await new FakeBalance(tinybar(9n)).hbar()).minor).toBe(9n);
  });

  test("FixedClock moves only when told", () => {
    const clock = new FixedClock(new Date("2026-12-05T09:00:00Z"));
    clock.advance(1500);
    expect(clock.now().toISOString()).toBe("2026-12-05T09:00:01.500Z");
  });

  test("must throws on null", () => {
    expect(() => must(null)).toThrow();
    expect(must(3)).toBe(3);
  });
});
