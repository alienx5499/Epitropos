import { sha256Hex } from "@epitropos/shared-kernel";
import type { SellerPromise } from "./promise.ts";

// A price from a public source the seller does not control.
export type RateReading = {
  readonly usdPerHbar: number;
  readonly source: string;
  // ISO time of the reading.
  readonly at: string;
};

// What the judge model saw, and nothing else; its hash is the proof of that.
export type JudgeInput = {
  readonly terms: {
    readonly seller: string;
    readonly endpoint: string;
    readonly fields: readonly string[];
    readonly freshField: string | null;
    readonly maxAgeSec: number;
    readonly maxLatencyMs: number;
  };
  readonly answer: unknown;
  readonly reference: RateReading;
};

export type AgentDecision = {
  readonly verdict: "trust" | "cancel";
  // At most MAX_REASON characters.
  readonly reason: string;
  readonly model: string;
  // 0x-prefixed sha256 hex of the canonical JSON of the JudgeInput.
  readonly inputHash: string;
  readonly rate: RateReading;
  // Whole millionths of a US dollar the inference cost.
  readonly costMicroUsd: number;
};

export const MAX_REASON = 200;
const MAX_FIELD_CHARS = 200;
const MAX_OTHER_KEYS = 10;
const MAX_OTHER_CHARS = 100;

export const clampReason = (s: string): string => s.trim().slice(0, MAX_REASON);

// Sorted keys at every level, so the same data always gives the same text and hash.
export const canonicalJson = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (typeof v === "object" && v !== null) {
    const o = v as Record<string, unknown>;
    const parts = Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`);
    return `{${parts.join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
};

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const promisedNames = (p: SellerPromise): string[] => [
  ...new Set([...p.fields, ...(p.freshField === null ? [] : [p.freshField])]),
];

const clip = (v: unknown, max: number): unknown => {
  const text = canonicalJson(v);
  return text.length > max ? { truncated: text.slice(0, max) } : v;
};

// Promised fields the answer does not carry. Padding cannot hide one, since fields are looked up by name.
export const missingPromised = (p: SellerPromise, answer: unknown): string[] => {
  const o = asRecord(answer);
  return promisedNames(p).filter((n) => o[n] === undefined || o[n] === null);
};

export const decisionHash = (d: AgentDecision): string => sha256Hex(canonicalJson(d));

export const inputHashOf = (i: JudgeInput): string => sha256Hex(canonicalJson(i));

// The judge sees every promised field by name, each bounded, and only a small sample of the
// rest, so a seller cannot push the fields it promised out of view by padding the answer.
export const judgeInputOf = (
  p: SellerPromise,
  answer: unknown,
  reference: RateReading,
): JudgeInput => {
  const o = asRecord(answer);
  const names = promisedNames(p);
  const promised = new Set(names);
  const rest = Object.keys(o)
    .filter((k) => !promised.has(k))
    .sort();
  return {
    terms: {
      seller: p.name,
      endpoint: p.endpoint.href,
      fields: p.fields,
      freshField: p.freshField,
      maxAgeSec: p.maxAgeSec,
      maxLatencyMs: p.maxLatencyMs,
    },
    answer: {
      promised: Object.fromEntries(names.map((n) => [n, clip(o[n] ?? null, MAX_FIELD_CHARS)])),
      other: Object.fromEntries(
        rest.slice(0, MAX_OTHER_KEYS).map((k) => [k, clip(o[k], MAX_OTHER_CHARS)]),
      ),
      otherKeyCount: rest.length,
    },
    reference,
  };
};

// An answer that lacks a promised field is not trusted and the model is not asked.
export const rejectedDecision = (input: JudgeInput, reason: string): AgentDecision => ({
  verdict: "cancel",
  reason: clampReason(reason),
  model: "none",
  inputHash: inputHashOf(input),
  rate: input.reference,
  costMicroUsd: 0,
});

export const JUDGE_UNAVAILABLE = "judge unavailable";

// The judge could not be asked or did not answer; the scheduled refund is the backstop, so
// the payment follows the deterministic path.
export const unavailableDecision = (
  now: Date,
  model: string,
  input: JudgeInput | null,
  costMicroUsd = 0,
): AgentDecision => ({
  verdict: "trust",
  reason: JUDGE_UNAVAILABLE,
  model,
  inputHash: input ? inputHashOf(input) : sha256Hex(""),
  rate: input?.reference ?? { usdPerHbar: 0, source: "none", at: now.toISOString() },
  costMicroUsd,
});

// Ledger money is tinybars: micro-dollars over dollars per HBAR, rounded up so cost is never undercounted.
export const microUsdToTinybars = (micro: number, usdPerHbar: number): bigint =>
  micro <= 0 || usdPerHbar <= 0 ? 0n : BigInt(Math.ceil((micro * 100) / usdPerHbar));
