import { type AccountId, type Money, Transient, withRetry } from "@epitropos/shared-kernel";
import type { Payouts } from "../../application/ports.ts";
import { classifyStatus, type HederaRunner } from "./client.ts";
import { transferOf } from "./transfer.ts";

export class HederaTreasury implements Payouts {
  constructor(
    private readonly runner: HederaRunner,
    private readonly escrow: string,
    private readonly retryBaseMs = 250,
  ) {}

  // Frozen once, so every retry resends the same transaction id and Hedera can only apply it once.
  async pay(i: { to: AccountId; amount: Money; memo: string }): Promise<{ txId: string }> {
    const tx = transferOf(this.escrow, i.to, i.amount).setTransactionMemo(i.memo);
    this.runner.freeze(tx);
    let attempt = 0;
    return withRetry(
      async () => {
        attempt++;
        const r = await this.runner.submit(tx);
        if (r.status === "SUCCESS") return { txId: r.txId };
        if (r.status !== "DUPLICATE_TRANSACTION" || attempt === 1) {
          throw classifyStatus(r.status, "payout");
        }
        // A duplicate only says a node saw this id; the first submission may have failed.
        const first = await this.runner.receipt(tx);
        if (first.status === "SUCCESS") return { txId: first.txId };
        throw classifyStatus(first.status, "payout");
      },
      {
        attempts: 3,
        baseMs: this.retryBaseMs,
        maxMs: 2000,
        isRetryable: (e) => e instanceof Transient,
      },
    );
  }
}
