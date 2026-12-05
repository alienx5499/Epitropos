import type { AccountId, Money, PaymentId } from "@epitropos/shared-kernel";
import type { FailReason, SellerResponse } from "../domain/check.ts";
import type { AgentDecision, JudgeInput, RateReading } from "../domain/decision.ts";
import type { DriftReport, IncomingTransfer } from "../domain/drift.ts";
import type { Escrow, EscrowState } from "../domain/escrow.ts";
import type { LedgerEntry, LedgerRow, LedgerTotals } from "../domain/ledger.ts";
import type { PromiseParse, SellerPromise } from "../domain/promise.ts";
import type { VerdictReceipt } from "../domain/receipt.ts";
import type { ReputationStore } from "./reputation-writer.ts";

export type SettledPayment = {
  paymentId: PaymentId;
  payer: AccountId;
  amount: Money;
  txId: string;
};

export type CheckLogEntry = {
  paymentId: PaymentId;
  seller: string;
  verdict: "pass" | "fail";
  reasons: readonly FailReason[];
  latencyMs: number;
  ageSec: number | null;
  price: Money;
  fee: Money;
  scheduleId: string | null;
  at: Date;
  // Set when the AI judge looked at a passing answer.
  agent?: {
    decision: AgentDecision;
    decisionHash: string;
    cancelTx: string | null;
    refundTx: string | null;
  };
};

export interface PaymentGateway {
  paymentRequired(
    p: SellerPromise,
    resource: string,
  ): Promise<{ status: 402; headers: Headers; body: unknown }>;
  // Throws PaymentRejected.
  settle(p: SellerPromise, resource: string, paymentHeader: string): Promise<SettledPayment>;
}

export interface RefundClock {
  // Idempotent per paymentId.
  start(i: {
    paymentId: PaymentId;
    buyer: AccountId;
    amount: Money;
    expiresAt: Date;
  }): Promise<{ scheduleId: string; txId: string }>;
  cancel(
    scheduleId: string,
  ): Promise<{ result: "cancelled"; txId: string } | { result: "already_executed" }>;
}

export interface ScheduleStatusReader {
  statuses(
    scheduleIds: readonly string[],
  ): Promise<Map<string, { executedAt: Date | null; deleted: boolean; txId: string | null }>>;
}

export interface Payouts {
  pay(i: { to: AccountId; amount: Money; memo: string }): Promise<{ txId: string }>;
}

export type PayoutQuery = {
  memo: string;
  to: AccountId;
  amount: Money;
  // The window any earlier payout attempt could have landed in.
  from: Date;
  until: Date;
};

export interface PayoutHistory {
  // The id of a successful transfer the escrow paid for and sent, crediting `to` with exactly
  // `amount` under this memo, or null. Throws Transient when it cannot tell.
  sentWithMemo(q: PayoutQuery): Promise<string | null>;
}

export interface ScheduleHistory {
  // The id of a schedule the escrow created under this memo within the window, or null. Throws
  // Transient when it cannot tell.
  createdWithMemo(q: { memo: string; from: Date; until: Date }): Promise<string | null>;
}

export interface CheckLog {
  append(e: CheckLogEntry): Promise<{ sequence: number; txId: string }>;
}

export interface AnswerJudge {
  // Never throws: when it cannot decide it answers trust, and the scheduled refund stays the backstop.
  judge(input: JudgeInput): Promise<AgentDecision>;
}

export interface ReferenceRate {
  // A price from a public source the seller does not control.
  current(): Promise<RateReading>;
}

export interface ReceiptLedger {
  // Idempotent per paymentId. Maps each id to the tx hash that wrote it, or null when it was
  // already on chain.
  record(rs: readonly VerdictReceipt[]): Promise<Map<PaymentId, string | null>>;
}

export interface PromiseDirectory {
  // Batched and cached.
  lookup(names: readonly string[]): Promise<Map<string, PromiseParse>>;
}

export interface SellerGateway {
  // Never throws on an HTTP status.
  call(endpoint: URL, timeoutMs: number): Promise<SellerResponse>;
}

export interface EscrowBalance {
  hbar(): Promise<Money>;
}

export interface TxFeeReader {
  fees(txIds: readonly string[]): Promise<Map<string, Money>>;
}

export interface ChainAudit {
  // Successful transfers in the window that credited the escrow, read over a bounded number of
  // pages; truncated says pages were left unread.
  incoming(q: {
    from: Date;
    until: Date;
  }): Promise<{ transfers: IncomingTransfer[]; truncated: boolean }>;
  // The mirror's result per transaction ("SUCCESS" or the failure code), null when it has no such
  // transaction. Ids it could not read are left out.
  results(txIds: readonly string[]): Promise<Map<string, string | null>>;
}

// Keeps only the newest drift report.
export interface AuditStore {
  saveAudit(r: DriftReport): Promise<void>;
  lastAudit(): Promise<DriftReport | null>;
}

export interface AccountFunders {
  // The wallet that created and funded each account. Accounts whose creation could not be found
  // are left out of the map and count as unverified.
  funders(accounts: readonly string[]): Promise<Map<string, string>>;
}

export interface EscrowStore extends ReputationStore {
  insertIfAbsent(e: Escrow): Promise<{ inserted: boolean; escrow: Escrow }>;
  get(id: PaymentId): Promise<Escrow | null>;
  // Throws StaleWrite when the stored version is not expectedVersion.
  save(e: Escrow, expectedVersion: number): Promise<void>;
  listByState(states: readonly EscrowState[], limit: number): Promise<Escrow[]>;
  // Escrows created in the window, newest first.
  listCreatedBetween(from: Date, until: Date, limit: number): Promise<Escrow[]>;
  // Escrows whose check log entry has not reached HCS yet.
  listLogPending(limit: number): Promise<Escrow[]>;
  // Final escrows whose Hedera fees are not booked yet.
  listUncosted(limit: number): Promise<Escrow[]>;
  // Final escrows with a verdict, a logged check and a booked payout or refund, whose receipt is
  // not written yet.
  listUnreceipted(limit: number): Promise<Escrow[]>;
  // Like save, and also reserves e.price against the seller's cap in the same atomic step. The
  // reserved total counts the payouts claimed for that seller in the current window, in flight or
  // paid; a window older than SELLER_CAP_WINDOW_HOURS starts over. Returns false and changes
  // nothing when it would pass the cap; throws StaleWrite like save.
  saveWithinSellerCap(e: Escrow, expectedVersion: number, cap: Money): Promise<boolean>;
  // What the seller's current window has reserved so far, in tinybars; zero once it has expired.
  sellerReserved(seller: string): Promise<bigint>;
  // Keeps one row per payment id and kind.
  appendLedger(row: LedgerEntry): Promise<void>;
  ledgerPage(
    cursor: string | null,
    limit: number,
  ): Promise<{ rows: LedgerRow[]; next: string | null }>;
  // Offset paging for the website's page numbers: the rows from `offset` on, in the same order as
  // ledgerPage, and the row count that tells how many pages there are.
  ledgerRowsAt(offset: number, limit: number): Promise<LedgerRow[]>;
  ledgerCount(): Promise<number>;
  // Totals over every row, computed where the rows live rather than by loading them all.
  ledgerTotals(builders: ReadonlySet<string>): Promise<LedgerTotals>;
}

// Reads Bitcoin-anchored verdict receipts back from the chain.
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
