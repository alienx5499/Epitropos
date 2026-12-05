import {
  type AccountId,
  type Asset,
  htsAsset,
  type Money,
  parseAccountId,
  parseMinor,
} from "@epitropos/shared-kernel";
import { MIN_FEE_TINYBARS } from "./fee.ts";

export type SellerPromise = {
  readonly name: string;
  readonly endpoint: URL;
  readonly payTo: AccountId;
  readonly price: Money;
  readonly fields: readonly string[];
  readonly freshField: string | null;
  readonly maxAgeSec: number;
  readonly maxLatencyMs: number;
  readonly refundAfterSec: number;
};

export type PromiseRecords = {
  readonly context: string | null;
  readonly endpoint: string | null;
  readonly promise: string | null;
};

export type PromiseParse =
  | { ok: true; promise: SellerPromise }
  | { ok: false; reason: "missing_record" | "bad_json" | "bad_field" | "pruned"; detail: string };

const MIN_REFUND_SEC = 60;
const MAX_REFUND_SEC = 3600;
const HBAR_TOKEN_ID = "0.0.0";

class BadField extends Error {}

const need = (ok: boolean, detail: string): void => {
  if (!ok) throw new BadField(detail);
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const wholeNumber = (v: unknown, name: string, min: number, max = Number.MAX_SAFE_INTEGER) => {
  need(
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max,
    `${name} out of range`,
  );
  return v as number;
};

// Local endpoints exist only for the demo seller on a laptop; a deployed escrow never allows them.
export type ParseOptions = { readonly allowLocal?: boolean };

const parseEndpoint = (raw: string, o: ParseOptions): URL => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadField("endpoint is not a URL");
  }
  const local = o.allowLocal === true && url.protocol === "http:" && url.hostname === "localhost";
  need(url.protocol === "https:" || local, "endpoint must be https");
  return url;
};

const parseAsset = (v: unknown): Asset => {
  need(typeof v === "string" && /^0\.0\.\d+$/.test(v), "asset must be a token id");
  return v === HBAR_TOKEN_ID ? "HBAR" : htsAsset(v as string);
};

const build = (
  name: string,
  endpoint: string,
  body: Record<string, unknown>,
  o: ParseOptions,
): SellerPromise => {
  need(body.v === 1, "unknown promise version");
  const asset = parseAsset(body.asset);
  need(typeof body.price === "string", "price must be a string of minor units");
  const price = parseMinor(asset, body.price as string);
  need(price.minor > 0n, "price must be above zero");
  // Every check keeps at least the fee floor, so an HBAR price at or under it would leave nothing
  // to pay the seller or to refund the buyer.
  need(
    asset !== "HBAR" || price.minor > MIN_FEE_TINYBARS,
    `an HBAR price must be above the ${MIN_FEE_TINYBARS} tinybar fee floor`,
  );
  need(typeof body.payTo === "string", "payTo must be an account id");
  need(
    Array.isArray(body.fields) && body.fields.every((f) => typeof f === "string" && f !== ""),
    "fields must be a list of names",
  );
  need(body.freshField === undefined || typeof body.freshField === "string", "bad freshField");
  return {
    name: name.trim().toLowerCase(),
    endpoint: parseEndpoint(endpoint, o),
    payTo: parseAccountId(body.payTo as string),
    price,
    fields: body.fields as string[],
    freshField: (body.freshField as string | undefined) ?? null,
    maxAgeSec: wholeNumber(body.maxAgeSec, "maxAgeSec", 1),
    maxLatencyMs: wholeNumber(body.maxLatencyMs, "maxLatencyMs", 1),
    refundAfterSec: wholeNumber(
      body.refundAfterSec,
      "refundAfterSec",
      MIN_REFUND_SEC,
      MAX_REFUND_SEC,
    ),
  };
};

export const parsePromise = (
  name: string,
  r: PromiseRecords,
  o: ParseOptions = {},
): PromiseParse => {
  if (r.promise === null || r.endpoint === null) {
    return { ok: false, reason: "missing_record", detail: "promise or endpoint record is empty" };
  }
  let body: unknown;
  try {
    body = JSON.parse(r.promise);
  } catch {
    return { ok: false, reason: "bad_json", detail: "promise record is not JSON" };
  }
  if (!isRecord(body)) {
    return { ok: false, reason: "bad_json", detail: "promise record is not a JSON object" };
  }
  try {
    return { ok: true, promise: build(name, r.endpoint, body, o) };
  } catch (e) {
    if (e instanceof BadField || e instanceof RangeError) {
      return { ok: false, reason: "bad_field", detail: e.message };
    }
    throw e;
  }
};
