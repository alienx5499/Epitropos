import { describe, expect, test } from "bun:test";
import { parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { decodeFunctionResult, encodeFunctionData, type Hex, keccak256, stringToBytes } from "viem";
import type { VerdictReceipt } from "../../src/domain/receipt.ts";
import { tachiKey, tachiRpc } from "../../src/infrastructure/tachi/tachi-client.ts";
import {
  RECEIPTS_ABI,
  receiptDigest,
  TachiReceipts,
} from "../../src/infrastructure/tachi/tachi-receipts.ts";

const VARS = ["TACHI_PRIVATE_KEY", "TACHI_RPC_URL", "TACHI_RECEIPTS_ADDRESS"] as const;
const live = process.env.RUN_LIVE === "1" && VARS.every((v) => process.env[v]);
const env = (name: (typeof VARS)[number]): string => process.env[name] as string;

describe.skipIf(!live)("verdict receipts on Tachi signet (live)", () => {
  test("records a receipt once and keeps its digest on a retry", async () => {
    const rpc = tachiRpc(env("TACHI_RPC_URL"));
    const contract = env("TACHI_RECEIPTS_ADDRESS");
    const ledger = new TachiReceipts({ rpc, key: tachiKey(env("TACHI_PRIVATE_KEY")), contract });
    const now = Date.now();
    const r: VerdictReceipt = {
      paymentId: parsePaymentId(`0.0.1@${Math.floor(now / 1000)}.${now % 1000}`),
      verdict: "fail",
      reasons: ["stale"],
      outcome: "refunded",
      price: tinybar(1n),
      logTx: "0.0.1@1.1",
      settleTx: "0.0.1@1.2",
    };
    const digestOnChain = async (): Promise<Hex> => {
      const res = await rpc.evmCall({
        to: contract,
        data: encodeFunctionData({
          abi: RECEIPTS_ABI,
          functionName: "digestOf",
          args: [keccak256(stringToBytes(r.paymentId))],
        }),
      });
      const raw = res.return_data ?? "";
      return decodeFunctionResult({
        abi: RECEIPTS_ABI,
        functionName: "digestOf",
        data: (raw.startsWith("0x") ? raw : `0x${raw}`) as Hex,
      });
    };

    const first = await ledger.record([r]);
    expect(first.get(r.paymentId)).toBeString();
    expect(await digestOnChain()).toBe(receiptDigest(r));

    const again = await ledger.record([r]);
    expect(again.get(r.paymentId)).toBeNull();
    expect(await digestOnChain()).toBe(receiptDigest(r));
    console.log(`receipt tx ${first.get(r.paymentId)}`);
  }, 180_000);
});
