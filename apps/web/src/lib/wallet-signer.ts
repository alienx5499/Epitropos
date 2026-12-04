import { AccountId, Hbar, TransactionId, TransferTransaction } from "@hiero-ledger/sdk";
import type { PaymentRequirements } from "@x402/core/types";
import type { ClientHederaSigner } from "@x402/hedera";

// Any wallet that signs Hedera transaction bytes (HashPack over WalletConnect) fits here.
export type SignBytes = (unsigned: Uint8Array) => Promise<Uint8Array>;

// Testnet consensus nodes 0.0.3 to 0.0.9; a frozen transaction must name its nodes up front.
const NODES = [3, 4, 5, 6, 7, 8, 9].map((n) => new AccountId(n));

// Builds the same transfer the x402 Hedera client builds, but leaves the signing to the
// visitor's wallet, so their key never touches this page.
export const walletSigner = (accountId: string, sign: SignBytes): ClientHederaSigner => ({
  accountId,
  async createPartiallySignedTransferTransaction(r: PaymentRequirements): Promise<string> {
    if (r.network !== "hedera:testnet") throw new Error("only hedera:testnet is supported");
    if (r.asset !== "0.0.0") throw new Error("only HBAR payments are supported");
    const feePayer = r.extra?.feePayer;
    if (typeof feePayer !== "string") throw new Error("feePayer is required in requirements.extra");
    const amount = BigInt(r.amount);
    if (amount <= 0n) throw new Error("amount must be above zero");
    const tx = new TransferTransaction()
      .addHbarTransfer(AccountId.fromString(accountId), Hbar.fromTinybars((-amount).toString()))
      .addHbarTransfer(AccountId.fromString(r.payTo), Hbar.fromTinybars(amount.toString()))
      .setTransactionId(TransactionId.generate(AccountId.fromString(feePayer)))
      .setNodeAccountIds(NODES)
      .freeze();
    return Buffer.from(await sign(tx.toBytes())).toString("base64");
  },
});
