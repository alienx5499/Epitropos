import { describe, expect, it } from "bun:test";
import { fromReceipt } from "../../src/infrastructure/hedera/client";

const id = (s: string) => ({ toString: () => s });
const long = (n: number) => ({ toNumber: () => n });

describe("fromReceipt", () => {
  it("keeps the topic id from a topic create receipt", () => {
    const r = fromReceipt(
      {
        status: id("SUCCESS"),
        scheduleId: null,
        topicId: id("0.0.777"),
        topicSequenceNumber: long(0),
      },
      "tx",
    );
    expect(r).toEqual({ status: "SUCCESS", scheduleId: null, txId: "tx", topicId: "0.0.777" });
  });

  it("keeps the sequence number from a topic message receipt", () => {
    const r = fromReceipt(
      { status: id("SUCCESS"), topicId: null, topicSequenceNumber: long(42) },
      "tx",
    );
    expect(r.sequence).toBe(42);
    expect(r.topicId).toBeUndefined();
  });

  it("keeps the schedule id and adds no topic fields for a schedule receipt", () => {
    const r = fromReceipt(
      { status: id("SUCCESS"), scheduleId: id("0.0.9"), topicId: null, topicSequenceNumber: null },
      "tx",
    );
    expect(r).toEqual({ status: "SUCCESS", scheduleId: "0.0.9", txId: "tx" });
  });
});
