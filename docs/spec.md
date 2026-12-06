# Epitropos spec

This is the product spec as the code stands today. Where my early plan and the code differ, this page follows the code.

## The problem

An agent pays for an API call over x402 and gets garbage back: stale data, a missing field, a slow answer. x402 has no dispute step, so the money is gone, and the seller is paid whether it answered or not.

Epitropos sits between the buyer agent and the seller. The buyer pays Epitropos. Epitropos starts a Hedera scheduled refund to the buyer that fires on its own at a fixed time. It calls the seller, checks the answer against the promise the seller published in ENS, and only pays the seller if the answer holds. If it does not, nobody has to do anything: the schedule runs and the buyer is refunded.

## Actors

| Actor | Role |
| --- | --- |
| Buyer agent | Pays over x402 on `hedera:testnet` and gets the seller's answer plus a verdict header. |
| Seller | Serves an HTTPS endpoint and publishes its terms as ENS text records on Sepolia. Nothing else to integrate. |
| Epitropos escrow | Holds the payment, owns the refund schedule, calls the seller, judges, pays out or refunds, and keeps the books. |
| AI judge | A model (Groq, configurable) that looks at an answer that already passed the rules and may recommend a cancel. |
| Hedera network | Settles payments, runs the scheduled refund, and hosts the HCS check log. |
| ENS | Stores the seller's promise and a public copy of its reputation. |
| Tachi | Bitcoin Signet contract that stores one receipt per finished escrow. |

## Payment lifecycle

1. The buyer calls `GET /api/call/<seller ENS name>`. Epitropos reads the promise from ENS. A missing, malformed or pruned seller gets `424` with `promise_invalid` and a reason. Without a payment header the answer is `402` with the payment terms.
2. With a payment header, Epitropos settles through the x402 facilitator. The Hedera transaction id of the payment is the payment id, and it keys everything after.
3. Epitropos inserts the escrow (state `opened`, expiry fixed as now plus `refundAfterSec`). Only the request that inserted it starts the clock.
4. Starting the clock creates one Hedera schedule that refunds the full price to the buyer at expiry, with memo `epitropos:refund:<paymentId>`. If the escrow account balance does not cover the price plus a 1 HBAR reserve, or the schedule cannot be created, the buyer is refunded directly (`refunded_direct`). If the outcome is unknown, the escrow stays `opened` and recovery retries, because a direct refund could pay twice.
5. At the same time Epitropos calls the seller, with a timeout of `maxLatencyMs` plus 500 ms.
6. The rules judge the answer. A pass moves to `passed`, a fail to `failed`.
7. On a pass, if the AI judge is configured it looks at the answer. Then the release step decides: cancel, hold, or pay.
8. Paying deletes the refund schedule first and sends the seller share only after the delete succeeds. If the schedule already ran, the buyer was already refunded and the seller is not paid.
9. On a fail Epitropos sends nothing. The schedule fires at expiry and reconcile books the refund.

### States

| State | Meaning | Moves to |
| --- | --- | --- |
| `opened` | Payment settled, refund clock not yet confirmed. | `clock_running`, `refunded_direct` |
| `clock_running` | Refund schedule exists, check not saved. | `passed`, `failed`, `refunded_late` |
| `passed` | The rules passed. Release is next. | `cancelling`, `awaiting_approval`, `agent_cancelling`, `refunded_late` |
| `cancelling` | Schedule delete in flight, seller payout owed. | `paid_out`, `refunded_late` |
| `awaiting_approval` | Held, not paid. | `refunded_late` |
| `agent_cancelling` | AI cancel: schedule delete then refund in flight. | `cancelled_by_agent`, `refunded_late` |
| `failed` | The rules failed. The schedule will refund. | `refunded` |
| `paid_out` | Final. Seller paid, Epitropos kept its fee. | none |
| `refunded` | Final. The scheduled refund ran after a fail. | none |
| `refunded_late` | Final. The schedule ran before Epitropos could delete it. | none |
| `refunded_direct` | Final. Epitropos refunded the buyer itself because no schedule could start. | none |
| `cancelled_by_agent` | Final. The AI cancelled and the buyer was refunded. | none |

Every move checks a version number, so two requests cannot both move the same escrow. A move the table does not list throws.

## The rules check

The rules run in this order, and all failing reasons are reported:

- `status_not_ok`: status outside 200 to 299.
- `bad_json`: the body is not a JSON object.
- `missing_field`: a promised field is absent or null.
- `too_slow`: the call timed out or took longer than `maxLatencyMs`.
- `stale`: the `freshField` stamp (ISO 8601 or epoch seconds) is older than `maxAgeSec`, more than 30 s in the future, or unreadable.

Seller calls only go to HTTPS hosts that resolve to public addresses, and a body over 256 KiB is cut off.

## The promise record

Three ENS text records on the seller name: `agent-context` (what the seller sells), `agent-endpoint[web]` (the URL Epitropos calls) and `eth.epitropos.promise`, a JSON object:

| Key | Rule |
| --- | --- |
| `v` | Must be `1`. |
| `payTo` | Hedera account id of the seller. |
| `asset` | `0.0.0` for HBAR, or an HTS token id (read with 6 decimals). |
| `price` | String of minor units. No floats. An HBAR price must be above the 0.5 HBAR fee floor, so a pass always leaves the seller something. |
| `fields` | Names the answer must carry. |
| `freshField` | Optional name of the timestamp field. |
| `maxAgeSec` | Whole number, at least 1. |
| `maxLatencyMs` | Whole number, at least 1. |
| `refundAfterSec` | Whole number from 60 to 3600. |

## Fees

The fee is the seller's commission on a sale, so only a pass pays it. It is `FEE_BPS` of the price, 300 basis points (3%), rounded down, with a floor of `MIN_FEE_TINYBARS` (50,000,000 tinybars, 0.5 HBAR) on HBAR prices. The seller gets the price minus the fee. At the demo price of 15 HBAR the fee is 0.5 HBAR.

A fail, a scheduled refund and an AI cancel return the full price to the buyer and earn nothing. The buyer never pays for a seller's bad answer.

Why the floor: one check costs the escrow about 0.23 to 0.26 HBAR in Hedera fees whatever the price, most of it the schedule create. Passes have to cover the checks that fail. At 0.5 HBAR per pass, the books break even at roughly half the checks passing.

## Guardrails

- Per-seller cap: an outside seller can be paid at most 1000 HBAR in a rolling 24 hour window without a person. A call that would go over gets `429 seller_daily_limit` before any payment is taken. The store also enforces the cap atomically when the payout is claimed, so two racing payments cannot both fit, and one that does not fit is held. The demo sellers pay into Epitropos's own seller account, so they have no cap.
- Approval hold: a payment above 50 HBAR, or in any asset other than HBAR, is never auto-paid. It goes to `awaiting_approval` and keeps its refund schedule.
- AI cancel window: the judge's cancel counts only while the escrow is `passed` and the schedule can still be deleted, meaning at least 20 s remain before expiry. Otherwise the decision is ignored.
- Scheduled refund backstop: the refund schedule is created before any seller call and removed only right before a payout or an AI refund. Whatever else goes wrong, the buyer's refund is already queued on Hedera.
- The buyer side has its own cap: the SDK never signs a payment above `maxTinybars` (default 20 HBAR).

## The AI judge

It runs only on a passing answer. It sees the seller's terms, every promised field by name (each clipped), a small sample of the other fields, and a reference HBAR price from an independent source. An answer missing a promised field is cancelled without asking the model. The model is told to cancel only when the answer is clearly wrong, for example a price more than 20 percent off the reference, and to trust when unsure. The answer is treated as untrusted data. A broken, slow or missing judge counts as trust, and the scheduled refund stays the backstop. The decision stores the verdict, a reason of at most 200 characters, the model name, a hash of exactly what the model saw, the reference rate and the inference cost, which is booked as a ledger cost.

## Reputation and pruning

Epitropos counts each seller's final verdicts in its own store: `paid_out` is a pass, `refunded` is a fail, `cancelled_by_agent` is a cancel. A seller is pruned once 3 of its last 5 verdicts are a fail or a cancel. A pruned seller stays pruned, and a call to it gets `424` with reason `pruned`. If the reputation store cannot be read, no seller is quoted. A public copy is written to the ENS text record `eth.epitropos.reputation`, at most 256 bytes, with short keys: `v`, `p` (passes), `f` (fails), `c` (cancels), `l` and `t` (last verdict and time), `r` (recent window) and `s` (status `a` or `p`). The store wins over ENS. A record that cannot be read or does not add up is treated as pruned.

## Receipts

When an escrow is final, has a verdict and a check log entry, and its payout or refund is booked, Epitropos writes one receipt to the Tachi `VerdictReceipts` contract. It holds a digest, a verdict code (0 fail, 1 pass, 2 cancelled by agent) and the `decisionHash`: the sha256 of the canonical JSON of the AI decision, or zero when no AI decision was made. The digest is the sha256 of a JSON object with fixed key order: `v`, `paymentId`, `verdict`, `reasons`, `outcome`, `price`, `asset`, `logTx`, `settleTx`. Anyone can rebuild it from the escrow API and compare. The contract skips an id it already holds. `GET /api/receipt/<escrowId>` verifies a receipt.

Each verdict also goes to an HCS topic as a check log entry: payment id, seller, verdict, reasons, latency, age, price, fee, schedule id, time, and when an AI decision exists, the decision, its hash and the cancel and refund transaction ids.

## Recovery and reconcile

Reconcile runs as a throttled series of steps, one after another, and a failing step does not stop the next:

- Start the refund clock of escrows stuck in `opened` (after 60 s, and only with 20 s or more before expiry).
- Mark refunds Hedera ran on its own and book each finished escrow's fees from the mirror node.
- Finish payouts whose schedule was deleted but whose seller was never paid, 180 s after expiry or the last try. The mirror node is read first so a payout that already landed is booked, not sent again.
- Finish AI cancels the same way, reading the mirror before deleting again.
- Write check log entries that failed, count verdicts not yet counted, and write receipts still owed.

Receipts, logs and reputation never undo or block a payout or refund.

## SDK and MCP

The SDK exports `createProtectedFetch` (pays through Epitropos and returns the verdict, escrow id, payment link, answer and a refund note), `quote` (an unpaid GET, no money moves), `checkEndpoint`, `ENDPOINT_KEY` and `ESCROW_ENS_NAME`. The verdict is one of `pass`, `fail`, `cancelled_by_agent`, `held`, `refunded` or `unknown`, taken from the `X-Epitropos-Verdict` header. The escrow id is in `X-Epitropos-Escrow`.

The read-only MCP server at `/api/mcp` has four tools: `read_promise`, `quote_call`, `get_escrow` and `ledger_totals`. None moves money or needs a key. Details are in `docs/mcp.md`.

Other routes: `/api/escrow/<id>`, `/api/ledger` and `/api/receipt/<id>`.

## Ledger

Rows are `fee_income`, `payout`, `refund`, `cost` and `inference_cost`, all in HBAR. Outside income is the fee income from payers not on the `BUILDER_ACCOUNTS` list. Net is income minus Hedera costs minus inference cost, and it can be below zero.

## Non-goals

- Mainnet.
- Disputes after a payout and partial refunds.
- Seller bonds. The fair next step: a seller stakes a deposit, and a failed check takes its cost from the seller instead of from Epitropos.
- Several facilitators or EVM networks.
- An approval screen. See the known limits.
- Accounts or login on the web app.

## Known limits

- Testnet only: Hedera testnet and Sepolia.
- A held escrow has no approval path in the code. It waits, and the scheduled refund ends it as `refunded_late`.
- Some rare cases are left for a person on purpose. An open found within 20 s of its expiry, or one whose direct refund was already tried, is not retried automatically, because only the transaction history could say what landed.
- Retries are safe only for the same signed payment. The x402 `payment-identifier` extension is not supported yet, so a buyer that times out and pays again with a new transaction opens a second escrow and is checked and charged again.
- The AI judge fails open. If it is down, a passing answer is paid on the rules alone.
- The judge can be wrong. The most a wrong cancel costs is an early refund to the buyer.
- The ENS promise and the reputation mirror are on a draft ENS standard and a test deployment.
