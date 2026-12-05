import type { Money, PaymentId } from "@epitropos/shared-kernel";
import { StaleWrite } from "../../application/errors.ts";
import type { EscrowStore } from "../../application/ports.ts";
import { type StoredReputation, VERDICT_STATES } from "../../application/reputation-writer.ts";
import { type Escrow, type EscrowState, FINAL_STATES } from "../../domain/escrow.ts";
import {
  type LedgerEntry,
  type LedgerRow,
  type LedgerTotals,
  totals,
} from "../../domain/ledger.ts";
import { SELLER_CAP_WINDOW_HOURS } from "../../domain/policy.ts";
import { owesReceipt } from "../../domain/receipt.ts";
import type { SellerReputation } from "../../domain/reputation.ts";

const rowKey = (r: LedgerEntry) => `${r.paymentId}|${r.kind}`;

// Sort key of a ledger row; the cursor is the key of the last row sent.
const orderKey = (r: LedgerEntry) => `${r.at.toISOString()}|${r.paymentId}|${r.kind}`;

export class MemoryEscrowStore implements EscrowStore {
  // The clock only times the seller cap's window; tests pass their own to move past it.
  constructor(private readonly now: () => number = Date.now) {}

  private readonly escrows = new Map<PaymentId, Escrow>();
  private readonly ledger = new Map<string, LedgerEntry>();
  private readonly reserved = new Map<string, bigint>();
  private readonly windowStart = new Map<string, number>();
  // Escrows already counted in `reserved`, like the cap_reserved column.
  private readonly capReserved = new Set<PaymentId>();
  private readonly reputation = new Map<string, StoredReputation>();
  // Escrows whose verdict is counted in `reputation`, like the reputed column.
  private readonly reputed = new Set<PaymentId>();

  async insertIfAbsent(e: Escrow): Promise<{ inserted: boolean; escrow: Escrow }> {
    const existing = this.escrows.get(e.paymentId);
    if (existing) return { inserted: false, escrow: existing };
    this.escrows.set(e.paymentId, e);
    return { inserted: true, escrow: e };
  }

  async get(id: PaymentId): Promise<Escrow | null> {
    return this.escrows.get(id) ?? null;
  }

  async save(e: Escrow, expectedVersion: number): Promise<void> {
    if (this.escrows.get(e.paymentId)?.version !== expectedVersion) {
      throw new StaleWrite(e.paymentId);
    }
    // Delete first so the map keeps least recently saved escrows at the front.
    this.escrows.delete(e.paymentId);
    this.escrows.set(e.paymentId, e);
  }

  async listByState(states: readonly EscrowState[], limit: number): Promise<Escrow[]> {
    const wanted = new Set(states);
    const out: Escrow[] = [];
    for (const e of this.escrows.values()) {
      if (out.length >= limit) break;
      if (wanted.has(e.state)) out.push(e);
    }
    return out;
  }

  async listCreatedBetween(from: Date, until: Date, limit: number): Promise<Escrow[]> {
    return [...this.escrows.values()]
      .filter((e) => e.createdAt >= from && e.createdAt <= until)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit);
  }

  async listLogPending(limit: number): Promise<Escrow[]> {
    return [...this.escrows.values()].filter((e) => e.logPending).slice(0, limit);
  }

  async listUncosted(limit: number): Promise<Escrow[]> {
    const final = await this.listByState(FINAL_STATES, Number.MAX_SAFE_INTEGER);
    return final.filter((e) => !e.costed).slice(0, limit);
  }

  async listUnreceipted(limit: number): Promise<Escrow[]> {
    return [...this.escrows.values()].filter(owesReceipt).slice(0, limit);
  }

  // Nothing awaits between the check and the write, so two racing claims cannot both fit.
  async saveWithinSellerCap(e: Escrow, expectedVersion: number, cap: Money): Promise<boolean> {
    if (this.escrows.get(e.paymentId)?.version !== expectedVersion) {
      throw new StaleWrite(e.paymentId);
    }
    // No await between the read and the write, so two racing claims cannot both fit.
    const reserved = this.reservedNow(e.seller) + e.price.minor;
    if (reserved > cap.minor) return false;
    if (!this.windowOpen(e.seller)) this.windowStart.set(e.seller, this.now());
    this.reserved.set(e.seller, reserved);
    this.capReserved.add(e.paymentId);
    this.escrows.delete(e.paymentId);
    this.escrows.set(e.paymentId, e);
    return true;
  }

  private windowOpen(seller: string): boolean {
    const opened = this.windowStart.get(seller);
    return opened !== undefined && this.now() - opened < SELLER_CAP_WINDOW_HOURS * 3_600_000;
  }

  private reservedNow(seller: string): bigint {
    return this.windowOpen(seller) ? (this.reserved.get(seller) ?? 0n) : 0n;
  }

  async sellerReserved(seller: string): Promise<bigint> {
    return this.reservedNow(seller);
  }

  // The migration's cap backfill: adds paid out and in-flight HBAR escrows not yet counted.
  backfillSellerSpend(): void {
    for (const e of this.escrows.values()) {
      const inFlight = e.state === "cancelling" || e.state === "paid_out";
      if (!inFlight || e.price.asset !== "HBAR" || this.capReserved.has(e.paymentId)) continue;
      if (!this.windowOpen(e.seller)) this.windowStart.set(e.seller, this.now());
      this.reserved.set(e.seller, (this.reserved.get(e.seller) ?? 0n) + e.price.minor);
      this.capReserved.add(e.paymentId);
    }
  }

  async appendLedger(row: LedgerEntry): Promise<void> {
    if (!this.ledger.has(rowKey(row))) this.ledger.set(rowKey(row), row);
  }

  // shortcut: sorts the whole ledger per page, fine for a local store, the Postgres store seeks an index.
  private sortedLedger(): LedgerRow[] {
    return [...this.ledger.values()]
      .sort((a, b) => (orderKey(a) > orderKey(b) ? -1 : orderKey(a) < orderKey(b) ? 1 : 0))
      .map((r) => ({ ...r, receipted: Boolean(this.escrows.get(r.paymentId)?.txs.receipt) }));
  }

  async ledgerPage(
    cursor: string | null,
    limit: number,
  ): Promise<{ rows: LedgerRow[]; next: string | null }> {
    const sorted = this.sortedLedger();
    const rest = cursor === null ? sorted : sorted.filter((r) => orderKey(r) < cursor);
    const rows = rest.slice(0, limit);
    const last = rows.at(-1);
    return { rows, next: rest.length > limit && last ? orderKey(last) : null };
  }

  async ledgerRowsAt(offset: number, limit: number): Promise<LedgerRow[]> {
    return this.sortedLedger().slice(offset, offset + limit);
  }

  async ledgerCount(): Promise<number> {
    return this.ledger.size;
  }

  async ledgerTotals(builders: ReadonlySet<string>): Promise<LedgerTotals> {
    return totals([...this.ledger.values()], builders);
  }

  async reputations(sellers: readonly string[]): Promise<Map<string, StoredReputation>> {
    const out = new Map<string, StoredReputation>();
    for (const s of sellers) {
      const hit = this.reputation.get(s);
      if (hit) out.set(s, hit);
    }
    return out;
  }

  async saveReputation(
    seller: string,
    rep: SellerReputation,
    expectedVersion: number,
    paymentId: PaymentId,
  ): Promise<boolean> {
    if (!this.escrows.has(paymentId) || this.reputed.has(paymentId)) return false;
    if ((this.reputation.get(seller)?.version ?? 0) !== expectedVersion) {
      throw new StaleWrite(seller);
    }
    this.reputation.set(seller, { rep, version: expectedVersion + 1 });
    this.reputed.add(paymentId);
    return true;
  }

  async listUnreputed(limit: number): Promise<Escrow[]> {
    const final = await this.listByState(VERDICT_STATES, Number.MAX_SAFE_INTEGER);
    return final.filter((e) => !this.reputed.has(e.paymentId)).slice(0, limit);
  }
}
