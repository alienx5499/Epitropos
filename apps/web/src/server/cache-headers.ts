import type { EscrowView } from "@epitropos/escrow";

// Only public, read-only answers get a shared cache. Anything that carries a payment or a secret
// (the paid call routes, the MCP endpoint) is NO_STORE, and so is every error.
export const NO_STORE = "no-store";
export const LEDGER_CACHE = "public, s-maxage=15, stale-while-revalidate=60";
const LIVE = "public, s-maxage=2";
const SETTLED = "public, s-maxage=86400, immutable";

// A final escrow still gains its Bitcoin receipt, so it stays short until that is written or off.
export const escrowCache = (v: EscrowView): string =>
  v.final && v.receipt?.status !== "pending" ? SETTLED : LIVE;

// Found receipts never change, but the Bitcoin anchor is added later, so one without it is short.
export const receiptCache = (found: { anchored: boolean }): string =>
  found.anchored ? SETTLED : "public, s-maxage=60";

export const withCache = (res: Response, value: string): Response => {
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", value);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};
