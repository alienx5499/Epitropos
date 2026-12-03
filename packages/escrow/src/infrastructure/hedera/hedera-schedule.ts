import { type AccountId, type Money, type PaymentId, Permanent } from "@epitropos/shared-kernel";
import {
  type PrivateKey,
  type PublicKey,
  ScheduleCreateTransaction,
  ScheduleDeleteTransaction,
  Timestamp,
} from "@hiero-ledger/sdk";
import type { RefundClock, ScheduleStatusReader } from "../../application/ports.ts";
import { classifyStatus, type HederaRunner } from "./client.ts";
import { transferOf } from "./transfer.ts";

type StartInput = { paymentId: PaymentId; buyer: AccountId; amount: Money; expiresAt: Date };

export const buildRefundSchedule = (
  i: StartInput,
  escrow: string,
  adminKey: PublicKey,
): ScheduleCreateTransaction =>
  new ScheduleCreateTransaction()
    .setScheduledTransaction(transferOf(escrow, i.buyer, i.amount))
    .setWaitForExpiry(true)
    .setExpirationTime(Timestamp.fromDate(i.expiresAt))
    .setAdminKey(adminKey)
    .setScheduleMemo(`epitropos:refund:${i.paymentId}`);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HederaSchedule implements RefundClock {
  constructor(
    private readonly runner: HederaRunner,
    private readonly escrow: string,
    private readonly adminKey: PrivateKey,
    private readonly mirror: ScheduleStatusReader,
    // The mirror lags consensus by a few seconds, so a confirmation polls a little.
    private readonly confirm = { tries: 5, delayMs: 2000 },
  ) {}

  // The escrow key signs as operator, so the inner transfer already holds every signature it needs.
  async start(i: StartInput): Promise<{ scheduleId: string; txId: string }> {
    const tx = buildRefundSchedule(i, this.escrow, this.adminKey.publicKey);
    const r = await this.runner.submit(tx);
    const known = r.status === "SUCCESS" || r.status === "IDENTICAL_SCHEDULE_ALREADY_CREATED";
    if (!known || !r.scheduleId) throw classifyStatus(r.status, "schedule create");
    return { scheduleId: r.scheduleId, txId: r.txId };
  }

  async cancel(
    scheduleId: string,
  ): Promise<{ result: "cancelled"; txId: string } | { result: "already_executed" }> {
    const tx = new ScheduleDeleteTransaction().setScheduleId(scheduleId);
    this.runner.freeze(tx);
    await tx.sign(this.adminKey);
    const r = await this.runner.submit(tx);
    if (r.status === "SUCCESS" || r.status === "SCHEDULE_ALREADY_DELETED") {
      return { result: "cancelled", txId: r.txId };
    }
    if (r.status === "SCHEDULE_ALREADY_EXECUTED") return { result: "already_executed" };
    // Testnet answers INVALID_SCHEDULE_ID once an executed schedule is gone; only the mirror can
    // tell that apart from a real bad id.
    if (r.status === "INVALID_SCHEDULE_ID") return this.confirmExecuted(scheduleId);
    throw classifyStatus(r.status, "schedule delete");
  }

  private async confirmExecuted(scheduleId: string): Promise<{ result: "already_executed" }> {
    for (let i = 0; i < this.confirm.tries; i++) {
      if (i > 0) await sleep(this.confirm.delayMs);
      const s = (await this.mirror.statuses([scheduleId])).get(scheduleId);
      if (s?.executedAt) return { result: "already_executed" };
    }
    throw new Permanent(`schedule ${scheduleId} is gone but the mirror shows no execution`);
  }
}
