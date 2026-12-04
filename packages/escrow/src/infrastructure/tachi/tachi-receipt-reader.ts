import type { PaymentId } from "@epitropos/shared-kernel";
import { TachiClient } from "@tachibtc/tachi-sdk-ts";
import { decodeFunctionResult, encodeFunctionData, type Hex, keccak256, stringToBytes } from "viem";
import type { VerdictReceipt } from "../../domain/receipt.ts";
import { classify, type TachiRpc } from "./tachi-client.ts";
import { RECEIPTS_ABI, VERDICT_CODES } from "./tachi-receipts.ts";

export type OnChainReceipt = {
  readonly digest: string;
  readonly decisionHash: string;
  readonly verdict: VerdictReceipt["verdict"];
};

// Bitcoin timestamp Tachi anchored a transaction to.
export type Anchor = { readonly btcHeight: number; readonly btcTimestamp: number };

export type ReceiptReader = {
  // Null when the contract holds no receipt for the id.
  read(paymentId: PaymentId): Promise<OnChainReceipt | null>;
  // Null when the node has no proof for the tx yet; never throws.
  anchor(txHash: string): Promise<Anchor | null>;
};

const VERDICT_NAMES = Object.fromEntries(
  Object.entries(VERDICT_CODES).map(([name, code]) => [code, name]),
) as Record<number, VerdictReceipt["verdict"]>;

// Read-only: needs the daemon URL and the contract address, never a key.
export class TachiReceiptReader implements ReceiptReader {
  constructor(
    private readonly rpc: Pick<TachiClient, "evmCall" | "getTransaction">,
    private readonly contract: string,
  ) {}

  async read(paymentId: PaymentId): Promise<OnChainReceipt | null> {
    const data = encodeFunctionData({
      abi: RECEIPTS_ABI,
      functionName: "receiptOf",
      args: [keccak256(stringToBytes(paymentId))],
    });
    let res: Awaited<ReturnType<TachiRpc["evmCall"]>>;
    try {
      res = await this.rpc.evmCall({ to: this.contract, data });
    } catch (err) {
      throw classify(err);
    }
    if (res.status !== 1) throw classify(new Error(`read failed: ${res.error ?? "reverted"}`));
    const [digest, decisionHash, verdict] = decodeFunctionResult({
      abi: RECEIPTS_ABI,
      functionName: "receiptOf",
      data: res.return_data as Hex,
    });
    if (/^0x0*$/.test(digest)) return null;
    return { digest, decisionHash, verdict: VERDICT_NAMES[verdict] ?? "fail" };
  }

  async anchor(txHash: string): Promise<Anchor | null> {
    try {
      const { hat } = await this.rpc.getTransaction(txHash, { hat: true });
      return hat ? { btcHeight: hat.btc_height, btcTimestamp: hat.btc_timestamp } : null;
    } catch {
      // The proof is extra evidence; a verify must not fail because it is missing or slow.
      return null;
    }
  }
}

export const tachiReceiptReader = (baseUrl: string, contract: string): TachiReceiptReader =>
  new TachiReceiptReader(new TachiClient({ baseUrl }), contract);
