import type { Escrow } from "../domain/escrow.ts";
import type { PayoutHistory, PayoutQuery } from "./ports.ts";
import { RECOVER_AFTER_SEC } from "./recover-payouts.ts";

// Asks the mirror whether an earlier attempt already paid. `lastAttemptMs` is the latest moment an
// earlier attempt could have begun; it lands within the wait after that.
export const sentBefore = (
  history: PayoutHistory,
  e: Escrow,
  q: Pick<PayoutQuery, "memo" | "to" | "amount">,
  lastAttemptMs: number,
): Promise<string | null> =>
  history.sentWithMemo({
    ...q,
    from: e.createdAt,
    until: new Date(lastAttemptMs + RECOVER_AFTER_SEC * 1000),
  });
