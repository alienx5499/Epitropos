import type { SellerReputation } from "@epitropos/escrow";
import { type Money, safeErrorText } from "@epitropos/shared-kernel";
import { directory } from "./directory.ts";
import { promiseTerms } from "./promise-terms.ts";

// Fixed wording only: lookup details can name internal URLs, so they are never shown.
const REASONS = {
  missing_record: "no promise is published yet",
  bad_json: "the record is not valid JSON",
  bad_field: "the record has an invalid field",
  pruned: "this seller was pruned after repeated failures",
} as const;

export type LivePromise =
  | {
      terms: [string, string][];
      refundAfterSec: number;
      readAt: Date;
      price: Money;
      reputation: SellerReputation | null;
    }
  | { error: string; pruned?: true };

export const readPromise = async (name: string): Promise<LivePromise> => {
  try {
    // Display may show a read up to a few minutes old while Sepolia is down, with its real time.
    const { value: parsed, readAt, reputation } = await directory().display(name);
    if (!parsed.ok && parsed.reason === "pruned") return { error: REASONS.pruned, pruned: true };
    if (!parsed.ok) {
      console.warn(`promise for ${name}: ${parsed.reason}: ${parsed.detail}`);
      return { error: REASONS[parsed.reason] };
    }
    if (!readAt) return { error: "no answer from ENS" };
    return {
      terms: promiseTerms(parsed.promise),
      refundAfterSec: parsed.promise.refundAfterSec,
      readAt,
      price: parsed.promise.price,
      reputation,
    };
  } catch (e) {
    // RPC errors can carry the provider URL and its key; only redacted text is logged.
    console.warn(`promise lookup for ${name} failed: ${safeErrorText(e)}`);
    return { error: "ENS could not be reached" };
  }
};
