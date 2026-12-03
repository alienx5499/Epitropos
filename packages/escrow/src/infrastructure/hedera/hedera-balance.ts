import { type Money, tinybar } from "@epitropos/shared-kernel";
import { AccountBalanceQuery, type Client } from "@hiero-ledger/sdk";
import type { EscrowBalance } from "../../application/ports.ts";

export class HederaBalance implements EscrowBalance {
  constructor(
    private readonly client: Client,
    private readonly escrow: string,
  ) {}

  // Balance queries are free on Hedera, so this runs before every new refund clock.
  async hbar(): Promise<Money> {
    const b = await new AccountBalanceQuery().setAccountId(this.escrow).execute(this.client);
    return tinybar(BigInt(b.hbars.toTinybars().toString()));
  }
}
