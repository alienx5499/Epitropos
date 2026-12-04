import type { ReputationVerdict, SellerReputation } from "../domain/reputation.ts";

export interface ReputationWriter {
  // Never rejects: a failed write is logged by the adapter and must not hold up a payout.
  record(seller: string, verdict: ReputationVerdict, at: Date): Promise<void>;
}

export type StoredReputation = { readonly rep: SellerReputation; readonly version: number };

// Epitropos's own copy of each seller's reputation: the source of truth. The ENS record is a
// public mirror of it.
export interface ReputationSource {
  // Batched: one round trip for any number of sellers. Sellers with no entry are absent.
  reputations(sellers: readonly string[]): Promise<Map<string, StoredReputation>>;
}

export interface ReputationStore extends ReputationSource {
  // Throws StaleWrite when the stored version is not expectedVersion (0 means no entry yet).
  saveReputation(seller: string, rep: SellerReputation, expectedVersion: number): Promise<void>;
}
