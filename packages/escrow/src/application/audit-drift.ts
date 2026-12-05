import { type Clock, safeErrorText } from "@epitropos/shared-kernel";
import {
  type Difference,
  type DriftReport,
  type HealStep,
  heldHbar,
  scheduleMismatches,
  stuckRows,
  unmatchedPayments,
} from "../domain/drift.ts";
import { type Escrow, type EscrowState, FINAL_STATES } from "../domain/escrow.ts";
import type { ChainAudit, EscrowBalance, EscrowStore, ScheduleStatusReader } from "./ports.ts";

export type AuditDeps = {
  readonly store: EscrowStore;
  readonly chain: ChainAudit;
  readonly statusReader: ScheduleStatusReader;
  readonly balance: EscrowBalance;
  readonly clock: Clock;
  // Accounts whose transfers to the escrow are top-ups, not payments.
  readonly float: ReadonlySet<string>;
};

export type AuditWindow = { readonly from: Date; readonly until: Date };

const ROW_LIMIT = 500;
// Each id is one mirror request, so a run checks only the newest few to respect its rate limit.
const TX_CHECKS = 25;
// Past the recovery steps' own wait, so a row they are about to finish is not called stuck.
const STUCK_GRACE_SEC = 900;
// A transaction the escrow just recorded may not have reached the mirror yet.
const MIRROR_LAG_MS = 300_000;
// A row is created a moment after its payment, so rows are read a little past the window.
const ROW_MARGIN_MS = 600_000;

export const NON_FINAL: readonly EscrowState[] = [
  "opened",
  "clock_running",
  "passed",
  "cancelling",
  "awaiting_approval",
  "agent_cancelling",
  "failed",
];

// The receipt lives on another chain, so the Hedera mirror cannot vouch for it.
const hederaTxs = (e: Escrow): string[] =>
  Object.entries(e.txs).flatMap(([kind, id]) => (kind !== "receipt" && id ? [id] : []));

type Guarded<T> = { value: T | null; note: string | null };

const byId = (rows: readonly Escrow[]) => [...new Map(rows.map((e) => [e.paymentId, e])).values()];

// Reads only: compares the store with the mirror and says what differs. One failing check is
// noted and the others still run. The mirror checks are independent, so they run together, and
// their notes and differences are still listed in a fixed order.
export const auditDrift = async (deps: AuditDeps, w: AuditWindow): Promise<DriftReport> => {
  const now = deps.clock.now();
  const notes: string[] = [];
  const guard = async <T>(name: string, run: () => Promise<T>): Promise<Guarded<T>> => {
    try {
      return { value: await run(), note: null };
    } catch (e) {
      return { value: null, note: `${name} check skipped: ${safeErrorText(e)}` };
    }
  };
  const [recent, live] = await Promise.all([
    deps.store.listCreatedBetween(
      new Date(w.from.getTime() - ROW_MARGIN_MS),
      new Date(w.until.getTime() + ROW_MARGIN_MS),
      ROW_LIMIT,
    ),
    deps.store.listByState(NON_FINAL, ROW_LIMIT),
  ]);
  if (recent.length === ROW_LIMIT) notes.push(`only the newest ${ROW_LIMIT} rows were compared`);
  if (live.length === ROW_LIMIT) notes.push(`only ${ROW_LIMIT} open rows were read`);
  const differences: Difference[] = [];

  const watched = byId([
    ...live.filter((e) => e.state === "clock_running"),
    ...recent.filter((e) => FINAL_STATES.includes(e.state)),
  ]).filter((e) => e.scheduleId !== null);
  const settled = recent.filter((e) => now.getTime() - e.createdAt.getTime() >= MIRROR_LAG_MS);
  const txIds = [...new Set(settled.flatMap(hederaTxs))].slice(0, TX_CHECKS);
  const skipped: Guarded<never> = { value: null, note: null };

  const [incoming, statuses, results, mirror] = await Promise.all([
    guard("payment", () => deps.chain.incoming(w)),
    watched.length > 0
      ? guard("schedule", () =>
          deps.statusReader.statuses(watched.map((e) => e.scheduleId as string)),
        )
      : skipped,
    txIds.length > 0 ? guard("transaction", () => deps.chain.results(txIds)) : skipped,
    guard("balance", () => deps.balance.hbar()),
  ]);

  if (incoming.note) notes.push(incoming.note);
  if (incoming.value) {
    if (incoming.value.truncated) notes.push("more payments than one run reads; the rest wait");
    differences.push(...unmatchedPayments(incoming.value.transfers, recent, deps.float));
  }

  if (statuses.note) notes.push(statuses.note);
  if (statuses.value) differences.push(...scheduleMismatches(watched, statuses.value));

  if (results.note) notes.push(results.note);
  if (results.value) {
    const owner = new Map(settled.flatMap((e) => hederaTxs(e).map((id) => [id, e.paymentId])));
    for (const id of txIds) {
      const r = results.value.get(id);
      if (r === undefined || r === "SUCCESS") continue;
      differences.push({
        kind: r === null ? "tx_missing" : "tx_failed",
        paymentId: owner.get(id) ?? null,
        txId: id,
        scheduleId: null,
        detail: r === null ? "recorded, but the mirror has no such transaction" : `result ${r}`,
        fix: null,
      });
    }
  }

  differences.push(...stuckRows(live, now, STUCK_GRACE_SEC));

  if (mirror.note) notes.push(mirror.note);
  return {
    at: now.toISOString(),
    from: w.from.toISOString(),
    until: w.until.toISOString(),
    differences,
    balance: mirror.value
      ? { mirror: mirror.value.minor.toString(), held: heldHbar(live).toString() }
      : null,
    healed: [],
    notes,
  };
};

export type Healers = Partial<Record<HealStep, () => Promise<number>>>;

// Runs only the existing recovery steps for the kinds of difference they already handle; it adds
// no money movement of its own. Each step runs once, one after another, since they share rows.
export const healDrift = async (report: DriftReport, healers: Healers): Promise<DriftReport> => {
  const steps = [...new Set(report.differences.flatMap((d) => (d.fix ? [d.fix] : [])))];
  const healed: { step: HealStep; fixed: number }[] = [];
  const notes = [...report.notes];
  for (const step of steps) {
    const run = healers[step];
    if (!run) continue;
    try {
      healed.push({ step, fixed: await run() });
    } catch (e) {
      notes.push(`${step} recovery failed: ${safeErrorText(e)}`);
    }
  }
  return { ...report, healed, notes };
};
