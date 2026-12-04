import {
  AccountId,
  Hbar,
  Transaction,
  TransactionId,
  TransferTransaction,
} from "@hiero-ledger/sdk";
import type { PaymentRequirements } from "@x402/core/types";
import type { ClientHederaSigner } from "@x402/hedera";

// Any wallet that signs Hedera transaction bytes (HashPack over WalletConnect) fits here.
export type SignBytes = (unsigned: Uint8Array) => Promise<Uint8Array>;

// One testnet node only: a WalletConnect wallet signs the body for the first node, and the
// facilitator may submit to any node the transaction names, so every named node must match.
const NODES = [new AccountId(3)];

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
    // btoa, not Buffer: this runs in the browser, which has no global Buffer.
    return btoa(String.fromCharCode(...(await sign(tx.toBytes()))));
  },
});

// The one DAppConnector method used here, so a fake can stand in for the wallet in tests.
export type TransactionSigningConnector = {
  signTransaction(params: {
    signerAccountId: string;
    transactionBody: Transaction;
  }): Promise<unknown>;
};

const messageOf = (e: unknown): string =>
  e instanceof Error
    ? e.message
    : typeof e === "object" && e !== null && "message" in e
      ? String(e.message)
      : String(e);

// Asks the wallet to sign (hedera_signTransaction) without submitting: the x402 facilitator adds
// its fee payer signature and submits. Wallet errors keep their text, since WalletConnect rejects
// with plain objects that x402 would otherwise report as "Unknown error".
export const connectorSignBytes =
  (connector: TransactionSigningConnector, accountId: string): SignBytes =>
  async (unsigned) => {
    let signed: unknown;
    try {
      signed = await connector.signTransaction({
        signerAccountId: `hedera:testnet:${accountId}`,
        transactionBody: Transaction.fromBytes(unsigned),
      });
    } catch (e) {
      throw new Error(`wallet: ${messageOf(e)}`);
    }
    if (!(signed instanceof Transaction)) throw new Error("wallet: no signed transaction returned");
    return signed.toBytes();
  };
