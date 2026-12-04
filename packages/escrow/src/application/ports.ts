import type { AccountId, Money, PaymentId } from "@epitropos/shared-kernel";
import type { FailReason, SellerResponse } from "../domain/check.ts";
import type { Escrow, EscrowState } from "../domain/escrow.ts";
import type { LedgerEntry, LedgerTotals } from "../domain/ledger.ts";
import type { PromiseParse, SellerPromise } from "../domain/promise.ts";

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

export interface PayoutHistory {
  // The id of a successful transfer from the escrow carrying this memo since `since`, or null.
  sentWithMemo(memo: string, since: Date): Promise<string | null>;
}

export interface CheckLog {
  append(e: CheckLogEntry): Promise<{ sequence: number; txId: string }>;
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

export interface EscrowStore {
  insertIfAbsent(e: Escrow): Promise<{ inserted: boolean; escrow: Escrow }>;
  get(id: PaymentId): Promise<Escrow | null>;
  // Throws StaleWrite when the stored version is not expectedVersion.
  save(e: Escrow, expectedVersion: number): Promise<void>;
  listByState(states: readonly EscrowState[], limit: number): Promise<Escrow[]>;
  // Final escrows whose Hedera fees are not booked yet.
  listUncosted(limit: number): Promise<Escrow[]>;
  // Keeps one row per payment id and kind.
  appendLedger(row: LedgerEntry): Promise<void>;
  ledgerPage(
    cursor: string | null,
    limit: number,
  ): Promise<{ rows: LedgerEntry[]; next: string | null }>;
  // Totals over every row, computed where the rows live rather than by loading them all.
  ledgerTotals(builders: ReadonlySet<string>): Promise<LedgerTotals>;
}
