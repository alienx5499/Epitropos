import { NO_STORE, withCache } from "../../../server/cache-headers.ts";
import { app } from "../../../server/composition-root.ts";
import { mcpResponse } from "../../../server/mcp-server.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The MCP endpoint published as agent-endpoint[mcp] on epitropos.eth. Read-only tools only.
export async function POST(req: Request) {
  const { deps, builders, receipts } = app();
  const res = await mcpResponse(
    {
      directory: deps.directory,
      store: deps.store,
      builders,
      receiptContract: receipts?.contract ?? null,
      origin: new URL(req.url).origin,
    },
    req,
  );
  return withCache(res, NO_STORE);
}

// Stateless: no server stream to open and no session to end.
const notAllowed = () =>
  Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null },
    { status: 405, headers: { Allow: "POST", "Cache-Control": NO_STORE } },
  );

export const GET = notAllowed;
export const DELETE = notAllowed;
