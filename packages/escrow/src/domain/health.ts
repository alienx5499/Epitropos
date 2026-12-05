import type { DriftReport } from "./drift.ts";

// The colour of a status light. Grey means "not in use", so it never counts against the whole.
export type Light = "green" | "yellow" | "red" | "grey";

const RANK: Record<Light, number> = { grey: 0, green: 1, yellow: 2, red: 3 };

// The worst light wins; grey is ignored, and all grey (or nothing) stays grey.
export const worst = (lights: readonly Light[]): Light =>
  lights.reduce<Light>((a, l) => (l !== "grey" && RANK[l] > RANK[a] ? l : a), "grey");

// A check older than this no longer says the books match right now.
export const FRESH_MS = 30 * 60_000;

export type DriftState = "never" | "open" | "stale" | "healed" | "partial" | "clear";

export const driftState = (r: DriftReport | null, now: Date): DriftState => {
  if (r === null) return "never";
  if (r.differences.length > 0) return "open";
  if (now.getTime() - new Date(r.at).getTime() > FRESH_MS) return "stale";
  if (r.healed.some((h) => h.fixed > 0)) return "healed";
  if (r.notes.length > 0) return "partial";
  return "clear";
};

const DRIFT_LIGHT: Record<DriftState, Light> = {
  never: "grey",
  open: "red",
  stale: "yellow",
  healed: "yellow",
  partial: "yellow",
  clear: "green",
};

export const driftLight = (s: DriftState): Light => DRIFT_LIGHT[s];
