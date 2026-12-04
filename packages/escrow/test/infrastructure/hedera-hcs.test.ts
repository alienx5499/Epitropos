import { describe, expect, test } from "bun:test";
import { Permanent, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import type { TopicMessageSubmitTransaction, Transaction } from "@hiero-ledger/sdk";
import type { CheckLogEntry } from "../../src/application/ports.ts";
import type { FailReason } from "../../src/domain/check.ts";
import type { HederaRunner, Submitted } from "../../src/infrastructure/hedera/client.ts";
import { encodeEntry, HederaHcs } from "../../src/infrastructure/hedera/hedera-hcs.ts";

const entry = (reasons: FailReason[]): CheckLogEntry => ({
  paymentId: parsePaymentId("0.0.9185802@1796218621.641600380"),
  seller: "stale.epitropos.eth",
  verdict: "fail",
  reasons,
  latencyMs: 412,
  ageSec: 600,
  price: tinybar(500_000_000n),
  fee: tinybar(0n),
  scheduleId: "0.0.11701318",
  at: new Date("2026-12-05T09:00:10Z"),
});

class Runner implements HederaRunner {
  sent: Transaction[] = [];
  constructor(private readonly result: Submitted) {}
  freeze(): void {}
  async submit(tx: Transaction): Promise<Submitted> {
    this.sent.push(tx);
    return this.result;
  }
  async receipt(): Promise<Submitted> {
    return this.result;
  }
}

describe("encodeEntry", () => {
  test("writes money as strings of minor units and lists the reasons", () => {
    const json = encodeEntry(entry(["stale"]));
    expect(json).toContain('"reasons":["stale"]');
    expect(json).toContain('"price":"500000000"');
    expect(JSON.parse(json)).toMatchObject({
      v: 1,
      verdict: "fail",
      ageSec: 600,
      at: "2026-12-05T09:00:10.000Z",
    });
  });

  test("40 reasons dedupe and stay under the 1024 byte message limit", () => {
    const many = Array.from({ length: 40 }, (_, i) => (i % 2 ? "stale" : "too_slow") as FailReason);
    const json = encodeEntry(entry(many));
    expect(new TextEncoder().encode(json).length).toBeLessThan(1024);
    expect(JSON.parse(json).reasons).toEqual(["too_slow", "stale"]);
  });
});

describe("encodeEntry with an agent decision", () => {
  const withAgent = (reason: string): CheckLogEntry => ({
    ...entry([]),
    verdict: "pass",
    agent: {
      decision: {
        verdict: "cancel",
        reason,
        model: "openai/gpt-oss-20b",
        inputHash: `0x${"ab".repeat(32)}`,
        rate: { usdPerHbar: 0.0499212, source: "coingecko", at: "2026-12-07T01:00:00.000Z" },
        costMicroUsd: 123,
      },
      decisionHash: `0x${"cd".repeat(32)}`,
      cancelTx: "0.0.9185802@1796218621.641600380",
      refundTx: "0.0.9185802@1796218622.641600380",
    },
  });

  test("carries every evidence field", () => {
    const json = JSON.parse(encodeEntry(withAgent("rate is off")));
    expect(json.agent).toMatchObject({
      verdict: "cancel",
      reason: "rate is off",
      model: "openai/gpt-oss-20b",
      costMicroUsd: 123,
      rate: { usdPerHbar: 0.0499212, source: "coingecko" },
      cancelTx: "0.0.9185802@1796218621.641600380",
      refundTx: "0.0.9185802@1796218622.641600380",
    });
    expect(json.agent.inputHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(json.agent.decisionHash).toMatch(/^0x[0-9a-f]{64}$/);
  });

  test("a 200 character reason of wide characters still fits in 1024 bytes", () => {
    const text = encodeEntry(withAgent("₿".repeat(200)));
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(1024);
    expect(JSON.parse(text).agent.reason.length).toBeGreaterThan(0);
  });
});

describe("HederaHcs", () => {
  test("submits the entry to the topic and returns the sequence number", async () => {
    const runner = new Runner({
      status: "SUCCESS",
      scheduleId: null,
      txId: "0.0.1@1.1",
      sequence: 17,
    });
    const log = new HederaHcs(runner, "0.0.555");
    expect(await log.append(entry(["stale"]))).toEqual({ sequence: 17, txId: "0.0.1@1.1" });
    const tx = runner.sent[0] as TopicMessageSubmitTransaction;
    expect(tx.topicId?.toString()).toBe("0.0.555");
  });

  test("a failed submit throws so the use case can mark the log pending", async () => {
    const runner = new Runner({ status: "INVALID_TOPIC_ID", scheduleId: null, txId: "0.0.1@1.1" });
    await expect(new HederaHcs(runner, "0.0.555").append(entry([]))).rejects.toThrow(Permanent);
  });
});
