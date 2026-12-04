import { safeErrorText } from "@epitropos/shared-kernel";
import type { Escrow } from "../domain/escrow.ts";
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

const VERDICT_OF: Partial<Record<Escrow["state"], ReputationVerdict>> = {
  paid_out: "pass",
  refunded: "fail",
  cancelled_by_agent: "cancelled_by_agent",
};

// Called once per escrow, right after the save that made its verdict final won the version check.
// Runs after the money moved and was booked, and swallows every error, so it can never undo or
// fail a payout or refund.
export const reportVerdict = async (
  writer: ReputationWriter | undefined,
  e: Escrow,
  at: Date,
): Promise<void> => {
  const verdict = VERDICT_OF[e.state];
  if (!writer || !verdict) return;
  try {
    await writer.record(e.seller, verdict, at);
  } catch (err) {
    console.warn(`reputation for ${e.seller} not recorded: ${safeErrorText(err)}`);
  }
};
