import { describe, expect, test } from "bun:test";
import { MemoryEscrowStore, parsePromise } from "@epitropos/escrow";
import { FakePromiseDirectory } from "@epitropos/testing";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mcpResponse } from "../src/server/mcp-server.ts";

const NAME = "rates.epitropos.eth";
const URL_MCP = new URL("https://epitropos.example/api/mcp");

const deps = {
  directory: new FakePromiseDirectory(
    new Map([
      [
        NAME,
        parsePromise(NAME, {
          context: null,
          endpoint: "https://rates.example/rate",
          promise: JSON.stringify({
            v: 1,
            payTo: "0.0.7001",
            asset: "0.0.0",
            price: "500000000",
            fields: ["hbarUsd"],
            maxAgeSec: 60,
            maxLatencyMs: 2000,
            refundAfterSec: 180,
          }),
        }),
      ],
    ]),
  ),
  store: new MemoryEscrowStore(),
  builders: new Set<string>(),
  receiptContract: null,
  origin: URL_MCP.origin,
};

// The client's HTTP requests go straight to the route's handler, in process.
const connect = async () => {
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(URL_MCP, {
      fetch: (input, init) => mcpResponse(deps, new Request(input, init)),
    }),
  );
  return client;
};

const text = (r: Awaited<ReturnType<Client["callTool"]>>) =>
  JSON.parse((r.content as { type: string; text: string }[])[0]?.text ?? "null");

describe("POST /api/mcp", () => {
  test("lists exactly the four read-only tools", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "get_escrow",
      "ledger_totals",
      "quote_call",
      "read_promise",
    ]);
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
    await client.close();
  });

  test("read_promise answers through the transport", async () => {
    const client = await connect();
    const r = await client.callTool({ name: "read_promise", arguments: { name: NAME } });
    expect(r.isError).toBe(false);
    expect(text(r)).toMatchObject({ name: NAME, price: "500000000", asset: "HBAR" });
    await client.close();
  });

  test("a name with URL parts is refused before any lookup", async () => {
    const client = await connect();
    const r = await client.callTool({
      name: "read_promise",
      arguments: { name: "https://x.example/a" },
    });
    expect(r.isError).toBe(true);
    await client.close();
  });
});
