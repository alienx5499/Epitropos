import { safeErrorText } from "@epitropos/shared-kernel";
import type { Escrow } from "../domain/escrow.ts";
import { type OpenEscrowDeps, startClock } from "./open-escrow.ts";

// The paid call that opened it may still be starting the clock this long after.
const OPEN_GRACE_SEC = 60;
// Hedera refuses a schedule that expires before it reaches consensus.
const EXPIRY_MARGIN_SEC = 20;

// shortcut: an open found within the margin of its expiry, or one whose direct refund was tried,
// is left opened for a person, since only the escrow's transaction history could tell whether its
// schedule or refund landed. Add that lookup if opens ever sit unvisited for minutes.
const due = (e: Escrow, now: Date) =>
  e.payoutTriedAt === null &&
  e.expiresAt !== null &&
  now.getTime() - e.createdAt.getTime() >= OPEN_GRACE_SEC * 1000 &&
  e.expiresAt.getTime() - now.getTime() >= EXPIRY_MARGIN_SEC * 1000;

// Starts the refund clock of escrows whose open stopped before the schedule was known: a function
// that died after the insert, or a schedule create whose outcome stayed unknown.
export const recoverOpened = async (deps: OpenEscrowDeps, limit = 50): Promise<number> => {
  const now = deps.clock.now();
  const stuck = (await deps.store.listByState(["opened"], limit)).filter((e) => due(e, now));
  let done = 0;
  // Sequential on purpose: each start is a Hedera transaction, and a few stuck escrows at most.
  for (const e of stuck) {
    try {
      if ((await startClock(deps, e)).state !== "opened") done++;
    } catch (err) {
      console.warn(`open recovery failed for ${e.paymentId}: ${safeErrorText(err)}`);
    }
  }
  return done;
};
