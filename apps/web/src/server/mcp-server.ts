import { safeErrorText } from "@epitropos/shared-kernel";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import * as z from "zod";
import {
  getEscrowTool,
  ledgerTotals,
  type McpToolDeps,
  quoteCall,
  readPromise,
  type ToolResult,
} from "./mcp-tools.ts";

// A dotted name without spaces or URL parts; the resolver then normalizes it per ENSIP-15.
const ensName = z
  .string()
  .min(3)
  .max(255)
  .regex(/^[^\s/?#@]+\.[^\s/?#@]+$/, "expected an ENS name such as weather.epitropos.eth");

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

// Unexpected errors can carry an RPC or database URL, so the caller gets a fixed word and the log
// gets redacted text.
const run = async (tool: string, f: () => Promise<ToolResult>) => {
  let r: ToolResult;
  try {
    r = await f();
  } catch (e) {
    console.warn(`mcp ${tool} failed: ${safeErrorText(e)}`);
    r = { ok: false, data: { error: "internal" } };
  }
  return {
    content: [{ type: "text" as const, text: JSON.stringify(r.data, null, 2) }],
    isError: !r.ok,
  };
};

export const mcpServer = (deps: McpToolDeps): McpServer => {
  const server = new McpServer({ name: "epitropos", version: "1.0.0" });
  server.registerTool(
    "read_promise",
    {
      description:
        "Read the promise a seller published in ENS (Sepolia): price, required fields, freshness, latency and refund window. Returns the parsed terms or a fixed failure reason.",
      inputSchema: { name: ensName.describe("Seller ENS name, e.g. weather.epitropos.eth") },
      annotations: { ...readOnly, openWorldHint: true },
    },
    ({ name }) => run("read_promise", () => readPromise(deps, name)),
  );
  server.registerTool(
    "quote_call",
    {
      description:
        "Quote a paid call to a seller through the Epitropos escrow: price, asset, refund window and the x402 URL to pay with your own x402 client.",
      inputSchema: { seller: ensName.describe("Seller ENS name, e.g. weather.epitropos.eth") },
      annotations: { ...readOnly, openWorldHint: true },
    },
    ({ seller }) => run("quote_call", () => quoteCall(deps, seller)),
  );
  server.registerTool(
    "get_escrow",
    {
      description:
        "Look up one escrow by its payment id (the Hedera transaction id of the payment): state, verdict, refund schedule, HashScan links and the Bitcoin Signet receipt if any.",
      inputSchema: {
        id: z.string().max(64).describe("Payment id, e.g. 0.0.7001@1764900000.123456789"),
      },
      annotations: { ...readOnly, openWorldHint: false },
    },
    ({ id }) => run("get_escrow", () => getEscrowTool(deps, id)),
  );
  server.registerTool(
    "ledger_totals",
    {
      description:
        "The escrow's own books in tinybar: fee income, Hedera costs, net, and income from payers outside the builders.",
      annotations: { ...readOnly, openWorldHint: false },
    },
    () => run("ledger_totals", () => ledgerTotals(deps)),
  );
  return server;
};

// Stateless with plain JSON replies, so each serverless request stands alone.
export const mcpResponse = async (deps: McpToolDeps, req: Request): Promise<Response> => {
  const server = mcpServer(deps);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    await server.close();
  }
};
