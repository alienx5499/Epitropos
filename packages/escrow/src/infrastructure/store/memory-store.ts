import type { Money, PaymentId } from "@epitropos/shared-kernel";
import { StaleWrite } from "../../application/errors.ts";
import type { EscrowStore } from "../../application/ports.ts";
import { type StoredReputation, VERDICT_STATES } from "../../application/reputation-writer.ts";
import { type Escrow, type EscrowState, FINAL_STATES } from "../../domain/escrow.ts";
import { type LedgerEntry, type LedgerTotals, totals } from "../../domain/ledger.ts";
import { owesReceipt } from "../../domain/receipt.ts";
import type { SellerReputation } from "../../domain/reputation.ts";

const rowKey = (r: LedgerEntry) => `${r.paymentId}|${r.kind}`;

// Sort key of a ledger row; the cursor is the key of the last row sent.
const orderKey = (r: LedgerEntry) => `${r.at.toISOString()}|${r.paymentId}|${r.kind}`;

export class MemoryEscrowStore implements EscrowStore {
  private readonly escrows = new Map<PaymentId, Escrow>();
  private readonly ledger = new Map<string, LedgerEntry>();
  private readonly reserved = new Map<string, bigint>();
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
    const reserved = (this.reserved.get(e.seller) ?? this.spentBefore(e.seller)) + e.price.minor;
    if (reserved > cap.minor) return false;
    this.reserved.set(e.seller, reserved);
    this.escrows.delete(e.paymentId);
    this.escrows.set(e.paymentId, e);
    return true;
  }

  // Same sum as the migration backfill, taken on a seller's first claim.
  private spentBefore(seller: string): bigint {
    let sum = 0n;
    for (const e of this.escrows.values()) {
      const counted = e.state === "cancelling" || e.state === "paid_out";
      if (e.seller === seller && e.price.asset === "HBAR" && counted) sum += e.price.minor;
    }
    return sum;
  }

  async appendLedger(row: LedgerEntry): Promise<void> {
    if (!this.ledger.has(rowKey(row))) this.ledger.set(rowKey(row), row);
  }

  // shortcut: sorts the whole ledger per page, fine for a local store, the Postgres store seeks an index.
  async ledgerPage(
    cursor: string | null,
    limit: number,
  ): Promise<{ rows: LedgerEntry[]; next: string | null }> {
    const sorted = [...this.ledger.values()].sort((a, b) =>
      orderKey(a) < orderKey(b) ? -1 : orderKey(a) > orderKey(b) ? 1 : 0,
    );
    const rest = cursor === null ? sorted : sorted.filter((r) => orderKey(r) > cursor);
    const rows = rest.slice(0, limit);
    const last = rows.at(-1);
    return { rows, next: rest.length > limit && last ? orderKey(last) : null };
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
