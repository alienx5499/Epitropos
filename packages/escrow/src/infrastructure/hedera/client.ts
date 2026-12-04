import { Permanent, Transient } from "@epitropos/shared-kernel";
import {
  AccountId,
  Client,
  PrivateKey,
  ReceiptStatusError,
  StatusError,
  type Transaction,
  type TransactionId,
  TransactionReceiptQuery,
} from "@hiero-ledger/sdk";

export type Submitted = {
  status: string;
  scheduleId: string | null;
  txId: string;
  sequence?: number;
  topicId?: string;
};

// The seam between the adapters and the network, so status mapping is testable offline.
export interface HederaRunner {
  freeze(tx: Transaction): void;
  // Returns the final status, success or not; throws Transient only when the outcome is unknown.
  submit(tx: Transaction): Promise<Submitted>;
  // The consensus status of an already submitted transaction, success or not; throws Transient
  // only when it cannot be read.
  receipt(tx: Transaction): Promise<Submitted>;
}

const TRANSIENT = new Set(["BUSY", "PLATFORM_TRANSACTION_NOT_CREATED", "PLATFORM_NOT_ACTIVE"]);

export const classifyStatus = (status: string, what: string): Error =>
  TRANSIENT.has(status) ? new Transient(`${what}: ${status}`) : new Permanent(`${what}: ${status}`);

export const txIdString = (id: TransactionId | null): string => {
  if (!id) throw new Permanent("transaction has no id after freeze");
  return id.toString();
};

export const parseKey = (raw: string): PrivateKey => PrivateKey.fromStringECDSA(raw);

// One client per process; the escrow account is the operator and pays every fee.
export const hederaClient = (accountId: string, privateKey: string): Client =>
  Client.forTestnet()
    .setOperator(AccountId.fromString(accountId), parseKey(privateKey))
    // One gRPC attempt may take 8 s; the whole request, retries included, gets 15 s.
    .setGrpcDeadline(8_000)
    .setRequestTimeout(15_000)
    .setMaxAttempts(3);

type ReceiptFields = {
  status: { toString(): string };
  scheduleId?: { toString(): string } | null;
  topicId?: { toString(): string } | null;
  topicSequenceNumber?: { toNumber(): number } | null;
};

// Topic create and topic message receipts carry the topic id and sequence; dropping them breaks the HCS log.
export const fromReceipt = (receipt: ReceiptFields, txId: string): Submitted => {
  const out: Submitted = {
    status: receipt.status.toString(),
    scheduleId: receipt.scheduleId?.toString() ?? null,
    txId,
  };
  if (receipt.topicId) out.topicId = receipt.topicId.toString();
  const seq = receipt.topicSequenceNumber?.toNumber();
  if (seq !== undefined && seq > 0) out.sequence = seq;
  return out;
};

const statusOf = (e: unknown, txId: string): Submitted => {
  if (e instanceof ReceiptStatusError) {
    const scheduleId = e.transactionReceipt.scheduleId?.toString() ?? null;
    return { status: e.status.toString(), scheduleId, txId };
  }
  if (e instanceof StatusError) return { status: e.status.toString(), scheduleId: null, txId };
  // Network errors and SDK timeouts: the transaction may or may not have reached consensus.
  throw new Transient(e instanceof Error ? e.message : String(e));
};

export const hederaRunner = (client: Client): HederaRunner => ({
  freeze(tx) {
    if (!tx.isFrozen()) tx.freezeWith(client);
  },
  async submit(tx) {
    if (!tx.isFrozen()) tx.freezeWith(client);
    const txId = txIdString(tx.transactionId);
    try {
      const receipt = await (await tx.execute(client)).getReceipt(client);
      return fromReceipt(receipt, txId);
    } catch (e) {
      return statusOf(e, txId);
    }
  },
  async receipt(tx) {
    const txId = txIdString(tx.transactionId);
    try {
      const receipt = await new TransactionReceiptQuery()
        .setTransactionId(txId)
        .setValidateStatus(false)
        .execute(client);
      return fromReceipt(receipt, txId);
    } catch (e) {
      return statusOf(e, txId);
    }
  },
});
