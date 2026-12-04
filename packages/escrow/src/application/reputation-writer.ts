import type { ReputationVerdict } from "../domain/reputation.ts";

export interface ReputationWriter {
  // Never rejects: a failed write is logged by the adapter and must not hold up a payout.
  record(seller: string, verdict: ReputationVerdict, at: Date): Promise<void>;
}
