import type { PaymentId } from "@epitropos/shared-kernel";
import type { EVMLog } from "@tachibtc/tachi-sdk-ts";
import {
  decodeEventLog,
  encodeFunctionData,
  type Hex,
  parseAbi,
  sha256,
  stringToBytes,
  toEventSelector,
} from "viem";
import type { ReceiptLedger } from "../../application/ports.ts";
import type { VerdictReceipt } from "../../domain/receipt.ts";
import { callTx, type SendOptions, sendEvm, type TachiKey, type TachiRpc } from "./tachi-client.ts";

export const RECEIPTS_ABI = parseAbi([
  "struct Entry { string paymentId; uint8 verdict; bytes32 digest; bytes32 decisionHash; }",
  "function record(Entry[] entries) returns (uint256 added)",
  "function recordOne(Entry e)",
  "error NotWriter()",
  "error EmptyDigest()",
  "error InvalidVerdict(uint8 verdict)",
  "error AlreadyRecorded(bytes32 id)",
  "function digestOf(bytes32 id) view returns (bytes32)",
  "function receiptOf(bytes32 id) view returns (bytes32 digest, bytes32 decisionHash, uint8 verdict)",
  "event Receipt(bytes32 indexed id, string paymentId, uint8 verdict, bytes32 digest, bytes32 decisionHash)",
]);

const RECEIPT_TOPIC = toEventSelector(
  "Receipt(bytes32 indexed id, string paymentId, uint8 verdict, bytes32 digest, bytes32 decisionHash)",
);

// Fail and pass keep the 0 and 1 the contract's old bool had.
export const VERDICT_CODES = { fail: 0, pass: 1, cancelled_by_agent: 2 } as const;

export const ZERO_HASH: Hex = `0x${"00".repeat(32)}`;

// Fixed key order, so anyone can rebuild the same bytes from the escrow API and compare digests.
export const encodeReceipt = (r: VerdictReceipt): string =>
  JSON.stringify({
    v: 1,
    paymentId: r.paymentId,
    verdict: r.verdict,
    reasons: r.reasons,
    outcome: r.outcome,
    price: r.price.minor.toString(),
    asset: r.price.asset === "HBAR" ? "HBAR" : r.price.asset.hts,
    logTx: r.logTx,
    settleTx: r.settleTx,
  });

export const receiptDigest = (r: VerdictReceipt): Hex => sha256(stringToBytes(encodeReceipt(r)));

const recordCalldata = (rs: readonly VerdictReceipt[]): Hex =>
  encodeFunctionData({
    abi: RECEIPTS_ABI,
    functionName: "record",
    args: [
      rs.map((r) => ({
        paymentId: r.paymentId,
        verdict: VERDICT_CODES[r.verdict],
        digest: receiptDigest(r),
        decisionHash: (r.decisionHash ?? ZERO_HASH) as Hex,
      })),
    ],
  });

// The contract emits Receipt only for ids it did not hold, so these are the ones this tx wrote.
const writtenIds = (logs: readonly EVMLog[], contract: string): Set<string> => {
  const ids = new Set<string>();
  for (const log of logs) {
    if (log.address.toLowerCase() !== contract.toLowerCase() || log.topics[0] !== RECEIPT_TOPIC) {
      continue;
    }
    const { args } = decodeEventLog({
      abi: RECEIPTS_ABI,
      eventName: "Receipt",
      data: log.data as Hex,
      topics: log.topics as [Hex, ...Hex[]],
    });
    ids.add(args.paymentId);
  }
  return ids;
};

export type TachiReceiptsConfig = {
  readonly rpc: TachiRpc;
  readonly key: TachiKey;
  readonly contract: string;
  readonly send?: SendOptions;
};

export class TachiReceipts implements ReceiptLedger {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly c: TachiReceiptsConfig) {}

  // One tx in flight per process: each spends the key's VTXOs and nonce.
  record(rs: readonly VerdictReceipt[]): Promise<Map<PaymentId, string | null>> {
    if (rs.length === 0) return Promise.resolve(new Map());
    const run = this.queue.then(() => this.send(rs));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async send(rs: readonly VerdictReceipt[]): Promise<Map<PaymentId, string | null>> {
    const data = recordCalldata(rs);
    const to = this.c.contract;
    const { hash, receipt } = await sendEvm(
      this.c.rpc,
      this.c.key,
      { to, data },
      callTx(to, data),
      this.c.send,
    );
    const written = writtenIds(receipt.logs, to);
    return new Map(rs.map((r) => [r.paymentId, written.has(r.paymentId) ? hash : null]));
  }
}
