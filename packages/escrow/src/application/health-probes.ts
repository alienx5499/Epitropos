import { type Clock, formatHbarRounded, tinybar } from "@epitropos/shared-kernel";
import { JUDGE_UNAVAILABLE } from "../domain/decision.ts";
import { stuckRows } from "../domain/drift.ts";
import { type DriftState, driftLight, driftState } from "../domain/health.ts";
import { NON_FINAL } from "./audit-drift.ts";
import { type HealthProbe, type Reading, timed } from "./health.ts";
import type { AuditStore, EscrowBalance, EscrowStore } from "./ports.ts";

// About twenty checks of Hedera fees; under it the escrow can still pay, but a top-up is due.
const FLOAT_FLOOR = tinybar(500_000_000n);
// The audit's own grace, so a row the recovery steps are about to finish is not called stuck.
const STUCK_GRACE_SEC = 900;
const JUDGE_LOOKBACK_MS = 24 * 3_600_000;

const probe = (key: string, name: string, check: () => Promise<Reading>): HealthProbe => ({
  key,
  name,
  check,
});

export const escrowAccountProbe = (balance: EscrowBalance): HealthProbe =>
  probe("escrow", "Escrow account", async () => {
    try {
      const { value, ms } = await timed(() => balance.hbar());
      const shown = `${formatHbarRounded(value.minor)} HBAR`;
      return value.minor >= FLOAT_FLOOR.minor
        ? { light: "green", text: `${shown} available`, latencyMs: ms }
        : {
            light: "yellow",
            text: `${shown}, below the ${formatHbarRounded(FLOAT_FLOOR.minor)} HBAR float`,
            latencyMs: ms,
          };
    } catch {
      return { light: "yellow", text: "balance not readable" };
    }
  });

// `persistent` is false for the in-memory store, which forgets everything on restart.
export const storeProbe = (store: EscrowStore, persistent: boolean): HealthProbe =>
  probe("store", "Escrow store", async () => {
    try {
      const { ms } = await timed(() => store.listByState(["opened"], 1));
      return persistent
        ? { light: "green", text: "answering queries", latencyMs: ms }
        : { light: "yellow", text: "memory only, nothing is kept between restarts", latencyMs: ms };
    } catch {
      return { light: "red", text: "not answering queries" };
    }
  });

export const refundsProbe = (store: EscrowStore, clock: Clock): HealthProbe =>
  probe("refunds", "Scheduled refunds", async () => {
    try {
      const rows = await store.listByState(NON_FINAL, 500);
      const late = stuckRows(rows, clock.now(), STUCK_GRACE_SEC).length;
      return late === 0
        ? { light: "green", text: "no escrow is past its expiry" }
        : { light: "red", text: `${late} escrow${late === 1 ? " is" : "s are"} past expiry` };
    } catch {
      return { light: "yellow", text: "escrows not readable" };
    }
  });

// Never calls Groq: the key's presence plus the newest judgment the store already holds.
export const judgeProbe = (configured: boolean, store: EscrowStore, clock: Clock): HealthProbe =>
  probe("judge", "AI judge", async () => {
    if (!configured) {
      return { light: "yellow", text: "no API key, payments follow the fixed rules alone" };
    }
    try {
      const now = clock.now();
      const recent = await store.listCreatedBetween(
        new Date(now.getTime() - JUDGE_LOOKBACK_MS),
        now,
        50,
      );
      const last = recent.find((e) => e.decision !== null)?.decision;
      if (last?.reason === JUDGE_UNAVAILABLE) {
        return {
          light: "yellow",
          text: "configured, the last judgment fell back to the fixed rules",
        };
      }
      return { light: "green", text: last ? "configured, last judgment answered" : "configured" };
    } catch {
      return { light: "green", text: "configured" };
    }
  });

const DRIFT_TEXT: Record<DriftState, string> = {
  never: "not checked yet",
  open: "differences are open",
  stale: "the last check is old",
  healed: "differences were self-healed",
  partial: "the last check was partial",
  clear: "0 differences",
};

export const driftProbe = (audits: Pick<AuditStore, "lastAudit">, clock: Clock): HealthProbe =>
  probe("drift", "Drift audit", async () => {
    try {
      const report = await audits.lastAudit();
      const state = driftState(report, clock.now());
      const open = report?.differences.length ?? 0;
      return {
        light: driftLight(state),
        text:
          state === "open" ? `${open} difference${open === 1 ? "" : "s"} open` : DRIFT_TEXT[state],
      };
    } catch {
      return { light: "yellow", text: "last check not readable" };
    }
  });
