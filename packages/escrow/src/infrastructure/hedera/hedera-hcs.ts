import { Permanent } from "@epitropos/shared-kernel";
import {
  type PrivateKey,
  TopicCreateTransaction,
  TopicMessageSubmitTransaction,
} from "@hiero-ledger/sdk";
import type { CheckLog, CheckLogEntry } from "../../application/ports.ts";
import { classifyStatus, type HederaRunner } from "./client.ts";

export const encodeEntry = (e: CheckLogEntry): string =>
  JSON.stringify({
    v: 1,
    paymentId: e.paymentId,
    seller: e.seller,
    verdict: e.verdict,
    // Each reason can repeat at most once, which keeps a message far below the 1024 byte cap.
    reasons: [...new Set(e.reasons)],
    latencyMs: e.latencyMs,
    ageSec: e.ageSec,
    price: e.price.minor.toString(),
    fee: e.fee.minor.toString(),
    scheduleId: e.scheduleId,
    at: e.at.toISOString(),
  });

export class HederaHcs implements CheckLog {
  constructor(
    private readonly runner: HederaRunner,
    private readonly topicId: string,
  ) {}

  async append(e: CheckLogEntry): Promise<{ sequence: number; txId: string }> {
    const tx = new TopicMessageSubmitTransaction()
      .setTopicId(this.topicId)
      .setMessage(encodeEntry(e));
    const r = await this.runner.submit(tx);
    if (r.status !== "SUCCESS") throw classifyStatus(r.status, "check log");
    if (r.sequence === undefined) throw new Permanent("check log receipt has no sequence number");
    return { sequence: r.sequence, txId: r.txId };
  }
}

// One topic for the escrow account; only its key may post, so the log cannot be spammed.
export const createCheckTopic = async (runner: HederaRunner, key: PrivateKey): Promise<string> => {
  const tx = new TopicCreateTransaction()
    .setTopicMemo("epitropos check log")
    .setAdminKey(key.publicKey)
    .setSubmitKey(key.publicKey);
  const r = await runner.submit(tx);
  if (r.status !== "SUCCESS" || !r.topicId) throw classifyStatus(r.status, "topic create");
  return r.topicId;
};
