import { describe, expect, test } from "bun:test";
import { parsePaymentId, Transient } from "@epitropos/shared-kernel";
import type { EVMCallResult } from "@tachibtc/tachi-sdk-ts";
import { encodeAbiParameters, type Hex } from "viem";
import { TachiReceiptReader } from "../../src/infrastructure/tachi/tachi-receipt-reader.ts";

const ID = parsePaymentId("0.0.123@1796210730.1");
const word = (n: number): Hex => `0x${n.toString(16).padStart(64, "0")}`;
const result = (digest: Hex, decision: Hex, verdict: number): EVMCallResult => ({
  status: 1,
  gas_used: 1,
  logs: [],
  return_data: encodeAbiParameters(
    [{ type: "bytes32" }, { type: "bytes32" }, { type: "uint8" }],
    [digest, decision, verdict],
  ),
});

const reader = (
  call: () => EVMCallResult,
  hat?: { btc_height: number; btc_timestamp: number } | Error,
) =>
  new TachiReceiptReader(
    {
      evmCall: async () => call(),
      getTransaction: async () => {
        if (hat instanceof Error) throw hat;
        return { hat } as never;
      },
    },
    "0x1111111111111111111111111111111111111111",
  );

describe("TachiReceiptReader", () => {
  test("decodes digest, decision hash and the cancelled verdict", async () => {
    const got = await reader(() => result(word(1), word(2), 2)).read(ID);
    expect(got).toEqual({ digest: word(1), decisionHash: word(2), verdict: "cancelled_by_agent" });
  });

  test("a zero digest means no receipt", async () => {
    expect(await reader(() => result(word(0), word(0), 0)).read(ID)).toBeNull();
  });

  test("a reverted read is an error and a network failure is transient", async () => {
    const reverted = reader(() => ({ status: 0, gas_used: 0, logs: [], error: "boom" }));
    await expect(reverted.read(ID)).rejects.toThrow("boom");
    const down = new TachiReceiptReader(
      {
        evmCall: async () => {
          throw new Error("POST /tachi_evmCall timed out after 30000ms (x)");
        },
      } as never,
      "0x1",
    );
    await expect(down.read(ID)).rejects.toThrow(Transient);
  });

  test("anchor returns the HAT height and time, or null when absent or failing", async () => {
    const hat = { btc_height: 5, btc_timestamp: 6 };
    expect(await reader(() => result(word(1), word(0), 1), hat).anchor("aa")).toEqual({
      btcHeight: 5,
      btcTimestamp: 6,
    });
    expect(await reader(() => result(word(1), word(0), 1)).anchor("aa")).toBeNull();
    expect(await reader(() => result(word(1), word(0), 1), new Error("x")).anchor("aa")).toBeNull();
  });

  test("anchor treats an empty HAT (height 0) as no anchor yet", async () => {
    const empty = { btc_height: 0, btc_timestamp: 0 };
    expect(await reader(() => result(word(1), word(0), 1), empty).anchor("aa")).toBeNull();
  });
});
