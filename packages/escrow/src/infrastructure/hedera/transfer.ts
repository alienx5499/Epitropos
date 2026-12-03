import type { Money } from "@epitropos/shared-kernel";
import { AccountId, Hbar, TokenId, TransferTransaction } from "@hiero-ledger/sdk";

// Money stays bigint until this line; the SDK takes tinybars or token units as Long-compatible.
export const transferOf = (from: string, to: string, amount: Money): TransferTransaction => {
  const tx = new TransferTransaction();
  const minor = amount.minor.toString();
  if (amount.asset === "HBAR") {
    return tx
      .addHbarTransfer(AccountId.fromString(from), Hbar.fromTinybars(`-${minor}`))
      .addHbarTransfer(AccountId.fromString(to), Hbar.fromTinybars(minor));
  }
  const token = TokenId.fromString(amount.asset.hts);
  return tx
    .addTokenTransfer(token, AccountId.fromString(from), -amount.minor)
    .addTokenTransfer(token, AccountId.fromString(to), amount.minor);
};
