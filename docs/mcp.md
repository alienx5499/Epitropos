# MCP server

Epitropos runs a read-only MCP server so other agents can read seller promises, quote a paid call, and check an escrow before or after they pay. No tool moves money or needs a key. Paying is done by the caller's own x402 client against `/api/call/<seller ENS name>`.

## Endpoint

`<APP_URL>/api/mcp`, Streamable HTTP, stateless, JSON replies. POST only; GET and DELETE answer 405.

Agents can find it in ENS (Sepolia) per ENSIP-26:

| Name | Key | Value |
| --- | --- | --- |
| `epitropos.eth` | `agent-context` | What Epitropos does and the tool list |
| `epitropos.eth` | `agent-endpoint[web]` | `<APP_URL>/api/call/` |
| `epitropos.eth` | `agent-endpoint[mcp]` | `<APP_URL>/api/mcp` |
| `weather.epitropos.eth`, `stale.epitropos.eth` | `agent-context` | What the seller returns, and a pointer to the MCP endpoint on `epitropos.eth` |

The sellers do not get an `agent-endpoint[mcp]` of their own. In ENSIP-26 the name is the agent, and the sellers themselves speak plain HTTPS, not MCP. The MCP server belongs to the escrow, so it sits on `epitropos.eth`.

## Tools

### `read_promise`

Input: `{ "name": "weather.epitropos.eth" }`

Output:

```json
{
  "name": "weather.epitropos.eth",
  "endpoint": "https://<APP_URL>/seller/rate",
  "payTo": "0.0.11645779",
  "price": "1500000000",
  "asset": "HBAR",
  "fields": ["hbarUsd", "asOf"],
  "freshField": "asOf",
  "maxAgeSec": 60,
  "maxLatencyMs": 3000,
  "refundAfterSec": 180,
  "terms": { "Price": "15 HBAR per call, paid into escrow", "...": "..." }
}
```

On a broken or missing record the result has `isError: true` and a fixed reason:

```json
{ "error": "promise_invalid", "reason": "missing_record", "detail": "ens read failed" }
```

`reason` is one of `missing_record`, `bad_json`, `bad_field`.

### `quote_call`

Input: `{ "seller": "weather.epitropos.eth" }`

Output:

```json
{
  "seller": "weather.epitropos.eth",
  "price": "1500000000",
  "priceText": "15 HBAR",
  "asset": "HBAR",
  "refundAfterSec": 180,
  "payUrl": "https://<APP_URL>/api/call/weather.epitropos.eth",
  "note": "GET payUrl with your own x402 client: it answers 402 with the payment terms, and your client signs and pays; this tool moves no money."
}
```

### `get_escrow`

Input: `{ "id": "0.0.8001@1764900000.123456789" }` (the Hedera transaction id of the payment, sent back in the `X-Epitropos-Escrow` header of a paid call)

Output: the escrow view (`state`, `final`, `verdict`, `scheduleId`, `expiresAt`, `txs`, `receipt`, amounts in tinybar as strings) plus links:

```json
{
  "paymentId": "0.0.8001@1764900000.123456789",
  "state": "paid_out",
  "verdict": { "kind": "pass" },
  "links": {
    "txs": { "payment": "https://hashscan.io/testnet/transaction/0.0.8001-1764900000-123456789" },
    "schedule": "https://hashscan.io/testnet/schedule/0.0.9100",
    "receipt": null
  }
}
```

Errors: `{ "error": "bad_id" }` for an id that is not a transaction id, `{ "error": "unknown_escrow" }` for one Epitropos never saw.

### `ledger_totals`

Input: none.

Output, in tinybar (100000000 tinybar = 1 HBAR):

```json
{
  "unit": "tinybar (100000000 tinybar = 1 HBAR)",
  "income": "40000000",
  "costs": "5000000",
  "net": "35000000",
  "outsideIncome": "30000000",
  "outsidePayers": ["0.0.5555"],
  "outsidePayerCount": 1
}
```

`outsidePayers` lists at most 20 accounts; `outsidePayerCount` is the full count.

## Try it

```sh
curl -s -X POST <APP_URL>/api/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

```sh
curl -s -X POST <APP_URL>/api/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"read_promise","arguments":{"name":"weather.epitropos.eth"}}}'
```

## Client config

Any client that supports remote Streamable HTTP servers:

```json
{
  "mcpServers": {
    "epitropos": {
      "type": "http",
      "url": "<APP_URL>/api/mcp"
    }
  }
}
```

With Claude Code: `claude mcp add --transport http epitropos <APP_URL>/api/mcp`.
