import { describe, expect, test } from "bun:test";
import {
  Permanent,
  parseAccountId,
  parsePaymentId,
  Transient,
  tinybar,
} from "@epitropos/shared-kernel";
import { FakeStatusReader } from "@epitropos/testing";
import {
  AccountId,
  PrivateKey,
  type ScheduleCreateTransaction,
  type Transaction,
  TransactionId,
  type TransferTransaction,
} from "@hiero-ledger/sdk";
import {
  classifyStatus,
  type HederaRunner,
  type Submitted,
} from "../../src/infrastructure/hedera/client.ts";
import {
  buildRefundSchedule,
  HederaSchedule,
} from "../../src/infrastructure/hedera/hedera-schedule.ts";
import { HederaTreasury } from "../../src/infrastructure/hedera/hedera-treasury.ts";

const escrow = parseAccountId("0.0.11640687");
const buyer = parseAccountId("0.0.9001");
const paymentId = parsePaymentId("0.0.9185802@1796218621.641600380");
const adminKey = PrivateKey.generateECDSA();
const expiresAt = new Date("2026-12-05T09:03:00Z");

class FakeRunner implements HederaRunner {
  readonly sent: Transaction[] = [];
  readonly asked: Transaction[] = [];
  frozen = 0;
  constructor(
    private readonly results: (Submitted | Error)[],
    private readonly receipts: Submitted[] = [],
  ) {}

  // Freezes offline, the way a client would, so signing works without a network.
  freeze(tx: Transaction): void {
    this.frozen++;
    tx.setNodeAccountIds([new AccountId(3)])
      .setTransactionId(TransactionId.generate(escrow))
      .freeze();
  }

  async submit(tx: Transaction): Promise<Submitted> {
    this.sent.push(tx);
    const next = this.results.shift();
    if (!next) throw new Error("no result queued");
    if (next instanceof Error) throw next;
    return next;
  }

  async receipt(tx: Transaction): Promise<Submitted> {
    this.asked.push(tx);
    const next = this.receipts.shift();
    if (!next) throw new Error("no receipt queued");
    return next;
  }
}

const ok = (over: Partial<Submitted> = {}): Submitted => ({
  status: "SUCCESS",
  scheduleId: null,
  txId: "0.0.11640687@1796218580.977391713",
  ...over,
});

describe("classifyStatus", () => {
  test("BUSY and platform hiccups are Transient", () => {
    for (const s of ["BUSY", "PLATFORM_TRANSACTION_NOT_CREATED", "PLATFORM_NOT_ACTIVE"]) {
      expect(classifyStatus(s, "x")).toBeInstanceOf(Transient);
    }
  });

  test("INVALID_SIGNATURE is Permanent", () => {
    expect(classifyStatus("INVALID_SIGNATURE", "x")).toBeInstanceOf(Permanent);
  });
});

describe("buildRefundSchedule", () => {
  test("wraps a full refund that waits for expiry, deletable by the admin key", () => {
    const tx: ScheduleCreateTransaction = buildRefundSchedule(
      { paymentId, buyer, amount: tinybar(500_000_000n), expiresAt },
      escrow,
      adminKey.publicKey,
    );
    expect(tx.getScheduleMemo).toBe(`epitropos:refund:${paymentId}`);
    expect(tx.waitForExpiry).toBe(true);
    expect(tx.expirationTime?.toDate().getTime()).toBe(expiresAt.getTime());
    expect(tx.adminKey?.toString()).toBe(adminKey.publicKey.toString());
  });
});

describe("HederaSchedule", () => {
  const start = { paymentId, buyer, amount: tinybar(500_000_000n), expiresAt };

  test("start returns the new schedule id and the create tx id", async () => {
    const runner = new FakeRunner([ok({ scheduleId: "0.0.11701319" })]);
    const s = new HederaSchedule(runner, escrow, adminKey, new FakeStatusReader());
    expect(await s.start(start)).toEqual({
      scheduleId: "0.0.11701319",
      txId: "0.0.11640687@1796218580.977391713",
    });
  });

  test("an identical schedule returns the first schedule id from the receipt", async () => {
    const runner = new FakeRunner([
      ok({ status: "IDENTICAL_SCHEDULE_ALREADY_CREATED", scheduleId: "0.0.11701319" }),
    ]);
    const s = new HederaSchedule(runner, escrow, adminKey, new FakeStatusReader());
    expect((await s.start(start)).scheduleId).toBe("0.0.11701319");
  });

  test("a BUSY create throws Transient so the use case can retry", async () => {
    const runner = new FakeRunner([ok({ status: "BUSY" })]);
    const s = new HederaSchedule(runner, escrow, adminKey, new FakeStatusReader());
    await expect(s.start(start)).rejects.toThrow(Transient);
  });

  test("cancel SUCCESS is cancelled with the delete tx id", async () => {
    const runner = new FakeRunner([ok({ txId: "0.0.11640687@1796218615.516981783" })]);
    const s = new HederaSchedule(runner, escrow, adminKey, new FakeStatusReader());
    expect(await s.cancel("0.0.11701319")).toEqual({
      result: "cancelled",
      txId: "0.0.11640687@1796218615.516981783",
    });
  });

  test("SCHEDULE_ALREADY_EXECUTED maps to already_executed", async () => {
    const runner = new FakeRunner([ok({ status: "SCHEDULE_ALREADY_EXECUTED" })]);
    const s = new HederaSchedule(runner, escrow, adminKey, new FakeStatusReader());
    expect(await s.cancel("0.0.11701319")).toEqual({ result: "already_executed" });
  });

  test("INVALID_SCHEDULE_ID is already_executed once the mirror shows the execution", async () => {
    const reader = new FakeStatusReader();
    reader.set("0.0.11701318", {
      executedAt: expiresAt,
      deleted: false,
      txId: "1796218736.012106881",
    });
    const runner = new FakeRunner([ok({ status: "INVALID_SCHEDULE_ID" })]);
    const s = new HederaSchedule(runner, escrow, adminKey, reader, { tries: 1, delayMs: 0 });
    expect(await s.cancel("0.0.11701318")).toEqual({ result: "already_executed" });
  });

  test("INVALID_SCHEDULE_ID with no execution on the mirror is Permanent, never a payout", async () => {
    const runner = new FakeRunner([ok({ status: "INVALID_SCHEDULE_ID" })]);
    const s = new HederaSchedule(runner, escrow, adminKey, new FakeStatusReader(), {
      tries: 2,
      delayMs: 0,
    });
    await expect(s.cancel("0.0.11701318")).rejects.toThrow(Permanent);
  });
});

describe("HederaTreasury", () => {
  const pay = { to: buyer, amount: tinybar(490_000_000n), memo: "epitropos:payout:x" };

  test("pays with one frozen transaction and returns its id", async () => {
    const runner = new FakeRunner([ok()]);
    const t = new HederaTreasury(runner, escrow, 0);
    expect(await t.pay(pay)).toEqual({ txId: "0.0.11640687@1796218580.977391713" });
    expect(runner.frozen).toBe(1);
    const tx = runner.sent[0] as TransferTransaction;
    expect(tx.transactionMemo).toBe("epitropos:payout:x");
  });

  test("a duplicate on retry is paid only when the first submission's receipt says SUCCESS", async () => {
    const runner = new FakeRunner(
      [new Transient("timeout"), ok({ status: "DUPLICATE_TRANSACTION" })],
      [ok()],
    );
    const t = new HederaTreasury(runner, escrow, 0);
    expect((await t.pay(pay)).txId).toBe("0.0.11640687@1796218580.977391713");
    expect(runner.frozen).toBe(1);
    expect(runner.sent[0]).toBe(runner.sent[1] as Transaction);
    expect(runner.asked[0]).toBe(runner.sent[0] as Transaction);
  });

  test("a duplicate whose first submission failed at consensus is Permanent, never paid", async () => {
    const runner = new FakeRunner(
      [new Transient("timeout"), ok({ status: "DUPLICATE_TRANSACTION" })],
      [ok({ status: "INSUFFICIENT_ACCOUNT_BALANCE" })],
    );
    await expect(new HederaTreasury(runner, escrow, 0).pay(pay)).rejects.toThrow(Permanent);
  });

  test("INSUFFICIENT_PAYER_BALANCE is Permanent", async () => {
    const runner = new FakeRunner([ok({ status: "INSUFFICIENT_PAYER_BALANCE" })]);
    await expect(new HederaTreasury(runner, escrow, 0).pay(pay)).rejects.toThrow(Permanent);
  });
});
