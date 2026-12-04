import { safeErrorText } from "@epitropos/shared-kernel";
import { amend } from "../domain/escrow.ts";
import { checkLogEntry } from "./check-log-entry.ts";
import { StaleWrite } from "./errors.ts";
import type { CheckLog, EscrowStore } from "./ports.ts";

export type RetryCheckLogsDeps = { readonly store: EscrowStore; readonly checkLog: CheckLog };

// Writes check log entries that HCS refused at check time.
// shortcut: two runs racing over one escrow can both write it, so HCS may hold a duplicate; the
// store keeps one tx id. Fine for an audit trail read by payment id; claim first if that changes.
export const retryCheckLogs = async (deps: RetryCheckLogsDeps, limit = 20): Promise<number> => {
  let done = 0;
  for (const e of await deps.store.listLogPending(limit)) {
    const entry = checkLogEntry(e);
    if (!entry) continue;
    try {
      const { txId } = await deps.checkLog.append(entry);
      const fresh = (await deps.store.get(e.paymentId)) ?? e;
      await deps.store.save(
        amend(fresh, { txs: { ...fresh.txs, log: txId }, logPending: false }),
        fresh.version,
      );
      done++;
    } catch (err) {
      if (err instanceof StaleWrite) continue;
      // If HCS refused this write it will refuse the next; the rest wait for the next run.
      console.warn(`check log retry failed for ${e.paymentId}: ${safeErrorText(err)}`);
      break;
    }
  }
  return done;
};
