import { CONTEXT_KEY, ENDPOINT_KEY, ESCROW_ENS_NAME, PROMISE_KEY } from "@epitropos/shared-kernel";

export { PROMISE_KEY };
export const PARENT = ESCROW_ENS_NAME;

export type PromiseFile = {
  label: string;
  path: string;
  context: string;
  promise: Record<string, unknown>;
};
export type NameRecords = { name: string; texts: { key: string; value: string }[] };

const httpsBase = (raw: string, what: string): string => {
  const url = new URL(raw);
  if (url.protocol !== "https:") throw new Error(`${what} must be https`);
  return url.toString().replace(/\/$/, "");
};

// The seller account is not a secret but differs per deployment, so it comes from the
// environment; every other term lives in the promise file that becomes the ENS record.
export const buildRecords = (
  f: PromiseFile,
  env: { payTo: string; sellerBase: string },
): NameRecords => {
  if (!/^0\.0\.\d+$/.test(env.payTo)) throw new Error("payTo must be a Hedera account id");
  const promise: Record<string, unknown> = { ...f.promise, payTo: env.payTo };
  if (typeof promise.price !== "string") throw new Error("price must be a string of minor units");
  return {
    name: `${f.label}.${PARENT}`,
    texts: [
      { key: CONTEXT_KEY, value: f.context },
      { key: ENDPOINT_KEY, value: `${httpsBase(env.sellerBase, "seller base")}${f.path}` },
      { key: PROMISE_KEY, value: JSON.stringify(promise) },
    ],
  };
};

export const escrowRecords = (appUrl: string): NameRecords => ({
  name: PARENT,
  texts: [
    {
      key: CONTEXT_KEY,
      value:
        "Epitropos: x402 escrow on Hedera testnet. Pay GET /api/call/<seller ENS name>; the seller is checked against its eth.epitropos.promise record, paid minus 2% on pass, and a scheduled refund returns your payment by itself on fail. Read-only MCP tools at agent-endpoint[mcp]: read_promise, quote_call, get_escrow, ledger_totals.",
    },
    { key: ENDPOINT_KEY, value: `${httpsBase(appUrl, "app url")}/api/call/` },
    // ENSIP-26: the MCP server that lets other agents read promises, quote calls and track escrows.
    { key: "agent-endpoint[mcp]", value: `${httpsBase(appUrl, "app url")}/api/mcp` },
  ],
});
