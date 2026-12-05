import type { SellerPromise } from "./promise.ts";

export type SellerResponse = {
  readonly status: number;
  readonly latencyMs: number;
  readonly body: unknown;
  readonly timedOut: boolean;
};

export const FAIL_REASONS = [
  "status_not_ok",
  "bad_json",
  "missing_field",
  "too_slow",
  "stale",
] as const;
export type FailReason = (typeof FAIL_REASONS)[number];

// What the check saw, kept so a check log entry can be written again later exactly as it was.
export type CheckMeasure = {
  readonly latencyMs: number;
  readonly ageSec: number | null;
  readonly at: Date;
};

export type Verdict = { kind: "pass" } | { kind: "fail"; reasons: readonly FailReason[] };

// Seller clocks drift a little; a stamp further ahead than this is not trusted as fresh.
const FUTURE_SKEW_MS = 30_000;
const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const stampMs = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v * 1000;
  if (typeof v !== "string") return null;
  if (/^\d+$/.test(v)) return Number(v) * 1000;
  const ms = ISO_8601.test(v) ? Date.parse(v) : Number.NaN;
  return Number.isNaN(ms) ? null : ms;
};

const statusOk = (r: SellerResponse): boolean => r.status >= 200 && r.status <= 299;

// A timed out call has no status or body to judge, so only its speed counts.
const hasBody = (r: SellerResponse): boolean => !r.timedOut && statusOk(r);

const objectBody = (r: SellerResponse): Record<string, unknown> | null =>
  hasBody(r) && isObject(r.body) ? r.body : null;

type Rule = (p: SellerPromise, r: SellerResponse, now: Date) => FailReason | null;

// Order of this list is the order reasons are reported in.
const RULES: readonly Rule[] = [
  (_p, r) => (!r.timedOut && !statusOk(r) ? "status_not_ok" : null),
  (_p, r) => (hasBody(r) && objectBody(r) === null ? "bad_json" : null),
  (p, r) => {
    const body = objectBody(r);
    return body !== null && p.fields.some((f) => isMissing(body, f)) ? "missing_field" : null;
  },
  (p, r) => (r.timedOut || r.latencyMs > p.maxLatencyMs ? "too_slow" : null),
  (p, r, now) => {
    const body = objectBody(r);
    return body !== null && isStale(p, body, now) ? "stale" : null;
  },
];

const isMissing = (body: Record<string, unknown>, name: string): boolean =>
  body[name] === undefined || body[name] === null;

const isStale = (p: SellerPromise, body: Record<string, unknown>, now: Date): boolean => {
  if (p.freshField === null) return false;
  // An absent stamp that the promise lists is already reported as missing_field.
  if (isMissing(body, p.freshField)) return !p.fields.includes(p.freshField);
  const ms = stampMs(body[p.freshField]);
  if (ms === null) return true;
  const age = now.getTime() - ms;
  return age > p.maxAgeSec * 1000 || age < -FUTURE_SKEW_MS;
};

// Whole seconds since the seller stamped the answer, for the check log; null when unreadable.
export const ageSec = (p: SellerPromise, body: unknown, now: Date): number | null => {
  if (p.freshField === null || !isObject(body)) return null;
  const ms = stampMs(body[p.freshField]);
  return ms === null ? null : Math.floor((now.getTime() - ms) / 1000);
};

export const judge = (p: SellerPromise, r: SellerResponse, now: Date): Verdict => {
  const reasons = RULES.flatMap((rule) => rule(p, r, now) ?? []);
  return reasons.length === 0 ? { kind: "pass" } : { kind: "fail", reasons };
};
