import {
  type AuditDeps,
  type AuditStore,
  auditDrift,
  type DriftReport,
  type Healers,
  healDrift,
} from "@epitropos/escrow";

// Audits the last `windowMs`, heals what the recovery steps cover, and keeps the report in this
// instance and in the store, so a cold instance still shows the last check.
export const auditRunner = (
  deps: AuditDeps,
  store: AuditStore,
  healers: Healers,
  windowMs: number,
) => {
  let last: DriftReport | null = null;
  const run = async (): Promise<DriftReport> => {
    const until = deps.clock.now();
    const from = new Date(until.getTime() - windowMs);
    const report = await healDrift(await auditDrift(deps, { from, until }), healers);
    last = report;
    await store.saveAudit(report);
    return report;
  };
  const latest = async (): Promise<DriftReport | null> => last ?? (await store.lastAudit());
  return { run, latest };
};
