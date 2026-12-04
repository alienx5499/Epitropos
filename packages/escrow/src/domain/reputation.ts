export const REPUTATION_KEY = "eth.epitropos.reputation";

export type ReputationVerdict = "pass" | "fail" | "cancelled_by_agent";
export type ReputationStatus = "active" | "pruned";

export type SellerReputation = {
  readonly passes: number;
  readonly fails: number;
  readonly cancels: number;
  readonly lastVerdict: ReputationVerdict | null;
  readonly lastAt: Date | null;
  // Newest last; bounded by the prune window, so the prune rule needs no other history.
  readonly recent: readonly ReputationVerdict[];
  readonly status: ReputationStatus;
};

// A seller is pruned once `maxBad` of its last `window` verdicts were a fail or a cancel.
export type PruneRule = { readonly window: number; readonly maxBad: number };

export const DEFAULT_PRUNE_RULE: PruneRule = { window: 5, maxBad: 3 };

// The text record is read by other agents, so it stays small enough for any resolver or gateway.
export const MAX_RECORD_BYTES = 256;
const MAX_WINDOW = 64;
const MAX_COUNT = 1_000_000_000;

export const emptyReputation = (): SellerReputation => ({
  passes: 0,
  fails: 0,
  cancels: 0,
  lastVerdict: null,
  lastAt: null,
  recent: [],
  status: "active",
});

const checkRule = (r: PruneRule): void => {
  const ok =
    Number.isInteger(r.window) &&
    Number.isInteger(r.maxBad) &&
    r.window >= 1 &&
    r.window <= MAX_WINDOW &&
    r.maxBad >= 1 &&
    r.maxBad <= r.window;
  if (!ok) throw new RangeError("prune rule needs 1 <= maxBad <= window <= 64");
};

const bump = (n: number): number => Math.min(n + 1, MAX_COUNT);

// Pure: the caller supplies the time. Once pruned, a seller stays pruned until its owner
// rewrites the record; later verdicts still count but cannot lift the status.
export const applyVerdict = (
  rep: SellerReputation,
  verdict: ReputationVerdict,
  at: Date,
  rule: PruneRule = DEFAULT_PRUNE_RULE,
): SellerReputation => {
  checkRule(rule);
  const recent = [...rep.recent, verdict].slice(-rule.window);
  const bad = recent.filter((v) => v !== "pass").length;
  return {
    passes: verdict === "pass" ? bump(rep.passes) : rep.passes,
    fails: verdict === "fail" ? bump(rep.fails) : rep.fails,
    cancels: verdict === "cancelled_by_agent" ? bump(rep.cancels) : rep.cancels,
    lastVerdict: verdict,
    lastAt: at,
    recent,
    status: rep.status === "pruned" || bad >= rule.maxBad ? "pruned" : "active",
  };
};

const CODE: Record<ReputationVerdict, string> = { pass: "p", fail: "f", cancelled_by_agent: "c" };
const FROM_CODE: Record<string, ReputationVerdict> = {
  p: "pass",
  f: "fail",
  c: "cancelled_by_agent",
};

// Short keys and a fixed key order give one canonical string per state.
export const encodeReputation = (rep: SellerReputation): string => {
  const body: Record<string, unknown> = {
    v: 1,
    p: rep.passes,
    f: rep.fails,
    c: rep.cancels,
  };
  if (rep.lastVerdict && rep.lastAt) {
    body.l = CODE[rep.lastVerdict];
    body.t = Math.floor(rep.lastAt.getTime() / 1000);
  }
  body.r = rep.recent.map((v) => CODE[v]).join("");
  body.s = rep.status === "pruned" ? "p" : "a";
  const text = JSON.stringify(body);
  if (new TextEncoder().encode(text).length > MAX_RECORD_BYTES) {
    throw new RangeError(`reputation record exceeds ${MAX_RECORD_BYTES} bytes`);
  }
  return text;
};

const count = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_COUNT;

// The record is untrusted input: anything not exactly what encodeReputation writes gives null.
export const decodeReputation = (raw: string): SellerReputation | null => {
  if (new TextEncoder().encode(raw).length > MAX_RECORD_BYTES) return null;
  let b: unknown;
  try {
    b = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof b !== "object" || b === null || Array.isArray(b)) return null;
  const o = b as Record<string, unknown>;
  if (o.v !== 1 || !count(o.p) || !count(o.f) || !count(o.c)) return null;
  if (typeof o.r !== "string" || o.r.length > MAX_WINDOW) return null;
  const recent: ReputationVerdict[] = [];
  for (const ch of o.r) {
    const v = FROM_CODE[ch];
    if (!v) return null;
    recent.push(v);
  }
  if (o.s !== "a" && o.s !== "p") return null;
  const hasLast = o.l !== undefined || o.t !== undefined;
  const last = typeof o.l === "string" ? FROM_CODE[o.l] : undefined;
  if (hasLast && (!last || typeof o.t !== "number" || !Number.isInteger(o.t) || o.t < 0)) {
    return null;
  }
  return {
    passes: o.p,
    fails: o.f,
    cancels: o.c,
    lastVerdict: hasLast ? (last as ReputationVerdict) : null,
    lastAt: hasLast ? new Date((o.t as number) * 1000) : null,
    recent,
    status: o.s === "p" ? "pruned" : "active",
  };
};
