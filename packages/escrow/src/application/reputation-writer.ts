import { type Clock, type PaymentId, safeErrorText } from "@epitropos/shared-kernel";
import type { Escrow } from "../domain/escrow.ts";
import {
  applyVerdict,
  emptyReputation,
  type ReputationVerdict,
  type SellerReputation,
} from "../domain/reputation.ts";
import { StaleWrite } from "./errors.ts";

// The public copy of a seller's reputation. Queues the write and returns at once; never throws.
export interface ReputationMirror {
  publish(seller: string, rep: SellerReputation): void;
}

export type StoredReputation = { readonly rep: SellerReputation; readonly version: number };

// Epitropos's own copy of each seller's reputation: the only source of truth. The ENS record is
// a public mirror of it and never feeds back into it.
export interface ReputationSource {
  // Batched: one round trip for any number of sellers. Sellers with no entry are absent.
  reputations(sellers: readonly string[]): Promise<Map<string, StoredReputation>>;
}

export interface ReputationStore extends ReputationSource {
  // Saves the reputation and marks the escrow's verdict as counted in one step. Returns false
  // when that escrow was already counted. Throws StaleWrite when the stored version is not
  // expectedVersion (0 means no entry yet).
  saveReputation(
    seller: string,
    rep: SellerReputation,
    expectedVersion: number,
    paymentId: PaymentId,
  ): Promise<boolean>;
  // Escrows with a final verdict not yet counted, oldest first: the retry list.
  listUnreputed(limit: number): Promise<Escrow[]>;
}

export type ReputationDeps = {
  readonly store: ReputationStore;
  readonly reputationMirror?: ReputationMirror;
};

const VERDICT_OF: Partial<Record<Escrow["state"], ReputationVerdict>> = {
  paid_out: "pass",
  refunded: "fail",
  cancelled_by_agent: "cancelled_by_agent",
};

// The final states that carry a verdict for the seller.
export const VERDICT_STATES = Object.keys(VERDICT_OF) as Escrow["state"][];

const STORE_RETRIES = 5;

// A seller the store has not seen starts empty; nothing is read from ENS.
const countOnce = async (
  store: ReputationStore,
  e: Escrow,
  verdict: ReputationVerdict,
  at: Date,
): Promise<SellerReputation | null> => {
  for (let attempt = 0; attempt < STORE_RETRIES; attempt++) {
    const hit = (await store.reputations([e.seller])).get(e.seller);
    const next = applyVerdict(hit?.rep ?? emptyReputation(), verdict, at);
    try {
      return (await store.saveReputation(e.seller, next, hit?.version ?? 0, e.paymentId))
        ? next
        : null;
    } catch (err) {
      if (!(err instanceof StaleWrite)) throw err;
    }
  }
  throw new Error("reputation changed under every retry");
};

// Called after the save that made the verdict final, once the money moved and was booked. Any
// error is logged and swallowed, so it can never undo or fail a payout or refund; the escrow then
// stays uncounted and retryReputations picks it up.
export const reportVerdict = async (deps: ReputationDeps, e: Escrow, at: Date): Promise<void> => {
  const verdict = VERDICT_OF[e.state];
  if (!verdict) return;
  try {
    const rep = await countOnce(deps.store, e, verdict, at);
    if (rep) deps.reputationMirror?.publish(e.seller, rep);
  } catch (err) {
    console.warn(`reputation for ${e.seller} not saved, retried later: ${safeErrorText(err)}`);
  }
};

// The reconcile step that counts verdicts whose first save failed.
export const retryReputations = async (
  deps: ReputationDeps & { readonly clock: Clock },
  limit = 50,
): Promise<number> => {
  const due = await deps.store.listUnreputed(limit);
  for (const e of due) await reportVerdict(deps, e, deps.clock.now());
  return due.length;
};
