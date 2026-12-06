<h1 align="center">
  <img src="apps/web/public/art/logo-192.png" alt="Epitropos logo: an hourglass" width="120" height="120">
  <br>
  Epitropos
</h1>

<p align="center"><b>Paid when it holds. Refunded when it doesn't.</b></p>

<p align="center">Your agent pays for an API call. If the answer breaks the seller's promise, the money comes back by itself.</p>

<p align="center"><a href="https://github.com/alienx5499/Epitropos/actions/workflows/ci.yml"><img src="https://github.com/alienx5499/Epitropos/actions/workflows/ci.yml/badge.svg" alt="CI"></a> <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-12302e?style=flat-square" alt="MIT license"></a></p>

![A small buyer, a hooded steward with a balance and a tall hourglass on a stone causeway by the sea](docs/img/hero.png)

**Zara's buyer agent pays 15 HBAR for a live HBAR/USD rate. The seller goes silent. Three minutes later Hedera sends the 15 HBAR back to her on its own, even if my server is down. Epitropos is an escrow for x402 calls: it reads the seller's promise from ENS, checks the answer against it, and pays the seller only when the answer holds. In one live run of 9 paid calls on Hedera testnet, 6 passed and paid the seller, 3 came back to the buyer, and the escrow ended 1.40 HBAR up.**

Built for ETHGlobal Agentic Markets.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/built-with-dark.png"><img src="docs/img/built-with-light.png" alt="Built with Hedera, x402, ENS, Tachi, Groq, HashPack, Neon, Next.js, Vercel, Bun, MCP and GitHub" width="860" height="135"></picture></p>

- Live site: https://epitropos.0xprabal.com
- Use it from your agent: https://epitropos.0xprabal.com/integrate
- Live ledger: https://epitropos.0xprabal.com/ledger
- Repo: https://github.com/alienx5499/Epitropos
- Video (3:22, 4K): https://youtu.be/BeOWlPiKXjw

https://github.com/user-attachments/assets/7123ee05-3ff4-4d42-9ed4-62fa21b2c470

Video chapters: [0:51](https://youtu.be/BeOWlPiKXjw?t=51) how it works · [1:24](https://youtu.be/BeOWlPiKXjw?t=84) the whole system · [1:39](https://youtu.be/BeOWlPiKXjw?t=99) live run · [2:03](https://youtu.be/BeOWlPiKXjw?t=123) refunds and the AI judge · [2:17](https://youtu.be/BeOWlPiKXjw?t=137) Hedera log and Bitcoin receipts · [2:30](https://youtu.be/BeOWlPiKXjw?t=150) ENS pruning and the escrow's books

Epitropos runs on Hedera testnet and Sepolia only. Every payment is test HBAR.

| At a glance |                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Refund      | Created as a Hedera scheduled transfer before the seller is called. It fires at expiry unless a pass deletes it first ([Hedera](#hedera))                            |
| Promise     | The seller's terms live in its ENS name on Sepolia, in the text record `eth.epitropos.promise` ([ENS](#ens))                                                         |
| Receipts    | One verdict receipt per finished escrow on Bitcoin Signet through Tachi; a second one is rejected with `AlreadyRecorded` ([Tachi](#tachi))                           |
| Money       | 3% fee on a pass, at least 0.5 HBAR; full refund on a fail. Live run: 3.00 HBAR earned, 1.59 HBAR of Hedera fees paid, net +1.40 ([economic model](#economic-model)) |
| Tests       | 790 passing, 3 skipped live network tests ([tests](#tests))                                                                                                          |
| Proof       | Every HashScan and Signet link from the live run is in [`docs/proof.md`](docs/proof.md)                                                                              |

## For judges: 5-minute path

No login is needed. The demo buyer pays from a testnet account, so you do not need a wallet.

1. Open https://epitropos.0xprabal.com and scroll to "Try a paid call".
2. Press "Good call". One real testnet payment goes to `weather.epitropos.eth`. The answer passes the check, the refund schedule is deleted and the seller is paid. Every step links to HashScan.
3. Press "Silent seller". The seller does not answer in time. Epitropos sends nothing. About three minutes later Hedera runs the scheduled refund on its own.
4. Press "Suspicious answer". The answer passes every rule, but its rate is far from an independent price. The AI judge cancels and the buyer is refunded at once.
5. Open https://epitropos.0xprabal.com/ledger. Each fee, payout, refund and Hedera cost is a row, and the totals are recomputed from the rows.
6. Open https://epitropos.0xprabal.com/sellers to read each seller's promise as published in ENS.

To pay from your own account, choose "My HashPack wallet" in the demo, or run the buyer agent from a terminal (see [Run a buyer agent](#run-a-buyer-agent)). A payment from an account that is not mine counts as outside income.

## Prize tracks

- Hedera, Most Profitable Agent: the escrow is an agent with its own Hedera account, [0.0.11732176](https://hashscan.io/testnet/account/0.0.11732176). It earns a fee on every pass and pays for its own inputs: the Hedera fees for each schedule, transfer and HCS message, and the AI judge's inference, which is booked as a cost. The revenue and cost ledger is live at `/ledger`, and every row links to HashScan. The setup, the architecture and the economic model are below.
- ENS: an agent finds a seller and its terms by name. Epitropos reads `agent-endpoint[web]` and `eth.epitropos.promise` from the seller's ENS name on every call, with nothing hard-coded, and writes the seller's reputation back to `eth.epitropos.reputation`. The names are on ENSv2 with a Permissioned Resolver, and the escrow agent's grant lets it set that one record and nothing else on the name. A seller with 3 fails or cancels in its last 5 verdicts is pruned, and a call to it gets `424` before any payment is taken. The four demo sellers stay callable so the demo keeps working, but their reputation record still says pruned. `epitropos.eth` itself publishes `agent-endpoint[mcp]` (ENSIP-26), so another agent can find the escrow's MCP server by name.
- Tachi: the `VerdictReceipts` contract on Bitcoin Signet stores one receipt per finished escrow. The live run has a real receipt and a real rejected second write ([`docs/proof.md`](docs/proof.md)).

## Tools and where they are used

<table>
<tr><th width="150">Tool</th><th>How Epitropos uses it</th><th>Where</th></tr>
<tr><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/tools/hedera-dark.png"><img src="docs/img/tools/hedera-light.png" alt="Hedera" height="33"></picture></td><td>The x402 payment settles on testnet. A <code>ScheduleCreate</code> queues the refund, a <code>ScheduleDelete</code> removes it before a payout, transfers pay the seller, an HCS topic logs every verdict, and the mirror node confirms what landed.</td><td><a href="packages/escrow/src/infrastructure/hedera"><code>infrastructure/hedera</code></a></td></tr>
<tr><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/tools/x402-dark.png"><img src="docs/img/tools/x402-light.png" alt="x402" height="22"></picture></td><td>The buyer pays through the normal x402 handshake on <code>hedera:testnet</code>. Without a payment header the call answers <code>402</code> with the terms.</td><td><a href="packages/escrow/src/infrastructure/x402"><code>infrastructure/x402</code></a><br><a href="apps/web/src/app/api/call"><code>api/call</code></a></td></tr>
<tr><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/tools/ens-dark.png"><img src="docs/img/tools/ens-light.png" alt="ENS" height="27"></picture></td><td>Holds each seller's endpoint, promise and reputation as text records on Sepolia. A script publishes them on ENSv2 with a Permissioned Resolver.</td><td><a href="packages/escrow/src/infrastructure/ens"><code>infrastructure/ens</code></a><br><a href="scripts/publish-promise.ts"><code>publish-promise.ts</code></a></td></tr>
<tr><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/tools/tachi-dark.png"><img src="docs/img/tools/tachi-light.png" alt="Tachi" height="25"></picture></td><td>Runs the <code>VerdictReceipts</code> contract on Bitcoin Signet.</td><td><a href="contracts/src/VerdictReceipts.sol"><code>VerdictReceipts.sol</code></a><br><a href="packages/escrow/src/infrastructure/tachi"><code>infrastructure/tachi</code></a></td></tr>
<tr><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/tools/hashpack-dark.png"><img src="docs/img/tools/hashpack-light.png" alt="HashPack" height="25"></picture></td><td>Lets a visitor pay a demo call from their own testnet account.</td><td><a href="apps/web/src/components/demo-panel.tsx"><code>demo-panel.tsx</code></a></td></tr>
<tr><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/tools/neon-dark.png"><img src="docs/img/tools/neon-light.png" alt="Neon" height="23"></picture></td><td>Postgres for escrows, the ledger and reputation.</td><td><a href="packages/escrow/src/infrastructure/store"><code>infrastructure/store</code></a></td></tr>
<tr><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/tools/mcp-dark.png"><img src="docs/img/tools/mcp-light.png" alt="MCP" height="26"></picture></td><td>A read-only server at <code>/api/mcp</code> with four tools for other agents.</td><td><a href="apps/web/src/app/api/mcp"><code>api/mcp</code></a><br><a href="docs/mcp.md"><code>docs/mcp.md</code></a></td></tr>
<tr><td align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/tools/groq-dark.png"><img src="docs/img/tools/groq-light.png" alt="Groq" height="25"></picture></td><td>The AI judge reads a passing answer next to an independent price and may cancel it.</td><td><a href="packages/escrow/src/infrastructure/judge"><code>infrastructure/judge</code></a></td></tr>
</table>

## The problem

An agent pays for an API call over x402 and gets garbage back: stale data, a missing field, or no answer at all. x402 has no dispute step, so the money is gone, and the seller is paid whether it answered or not.

![An empty market stall with a coin funnel and a locked strongbox, next to a broken causeway out to sea](apps/web/public/art/problem-2400.webp)

## How it works

1. Pay. The buyer agent calls `GET /api/call/<seller ENS name>` and pays the price over x402. The payment lands in the escrow account.
2. Queue the refund. Before the seller is called, Epitropos creates one Hedera schedule that sends the full price back to the buyer at expiry, 60 to 3600 seconds later as the promise sets.
3. Check. Epitropos calls the seller and checks the answer against the promise it read from ENS: status, JSON, the promised fields, speed and freshness. On a pass, an AI judge compares the answer with an independent price and may cancel.
4. Settle. On a pass, Epitropos deletes the schedule first and pays the seller only after the delete succeeds. On a fail it sends nothing, and Hedera runs the refund at expiry. Every verdict goes to the HCS log, and a receipt goes to Bitcoin Signet.

![How a payment moves: paid into escrow, promise read, answer weighed, then the seller is paid or the refund runs](docs/img/how-it-works.png)

The demo seller is called `weather.epitropos.eth`, after the usual name for an x402 demo seller. It returns a live HBAR/USD rate read from the Hedera mirror node's exchange rate, so the freshness check has something real to test. `stale.epitropos.eth`, `silent.epitropos.eth` and `sus.epitropos.eth` break the promise in three different ways.

## Architecture

![Map of the system: the buyer agent pays through x402 into the Epitropos escrow; the escrow sets the Hedera scheduled refund, writes to the HCS log, reads the ENS promise, calls the seller API, keeps its records in Neon and writes receipts to Bitcoin through Tachi](apps/web/public/art/map-2400.webp)

<details>
<summary>Folder by folder</summary>

| Folder                                             | What it holds                                                                                                                                                                     |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`packages/escrow`](packages/escrow)               | The escrow: rules, states, fees and reputation in `domain`, the payment steps in `application`, and the Hedera, ENS, Tachi, x402, judge and Postgres adapters in `infrastructure` |
| [`packages/sdk`](packages/sdk)                     | `createProtectedFetch` and `quote` for buyer agents                                                                                                                               |
| [`packages/shared-kernel`](packages/shared-kernel) | Types and ENS keys shared by every part                                                                                                                                           |
| [`apps/web`](apps/web)                             | The Next.js site, the paid call route, the ledger, the MCP server and the demo sellers                                                                                            |
| [`apps/agent`](apps/agent)                         | The buyer agent command                                                                                                                                                           |
| [`apps/seller`](apps/seller)                       | A standalone copy of the rate seller                                                                                                                                              |
| [`contracts`](contracts)                           | `VerdictReceipts.sol` and its Foundry tests                                                                                                                                       |
| [`scripts`](scripts)                               | Topic creation, ENS publishing, contract deploy, database migration and benchmarks                                                                                                |

</details>

Each escrow moves through fixed states (`opened`, `clock_running`, `passed`, `failed`, `paid_out`, `refunded` and a few more), and every move checks a version number, so two requests cannot both settle the same escrow. The full table is in [`docs/spec.md`](docs/spec.md).

## Hedera

The escrow agent owns account [0.0.11732176](https://hashscan.io/testnet/account/0.0.11732176). It holds the payments and pays every Hedera fee itself.

- x402 escrow. The buyer's payment settles through the x402 facilitator into the escrow account. The Hedera transaction id of the payment keys everything after.
- A refund that fires by itself. Right after the payment, the escrow submits a `ScheduleCreate` that refunds the full price to the buyer at expiry, with the memo `epitropos:refund:<paymentId>`. Nobody has to press anything for it to run. In the live run, schedules [0.0.11755945](https://hashscan.io/testnet/schedule/0.0.11755945) and [0.0.11755951](https://hashscan.io/testnet/schedule/0.0.11755951) refunded the two failed calls with no transaction from me.
- `ScheduleDelete` before payout. On a pass the schedule is deleted first, and the seller is paid only after the delete succeeds. If the schedule already ran, the buyer has been refunded and the seller is not paid. Nobody gets paid twice.
- HCS check log. Every verdict, pass, fail or judge cancel, is a message on topic [0.0.11747445](https://hashscan.io/testnet/topic/0.0.11747445): the payment id, seller, verdict, reasons, latency, price, fee and schedule id, plus the judge's decision when there is one.
- Mirror node reconcile. A throttled reconcile reads the mirror node to mark refunds Hedera ran on its own, book each escrow's real fees, and finish a payout or a judge cancel that stopped halfway. It reads the mirror first, so a payout that already landed is booked, not sent again.

If the escrow balance cannot cover the price plus a 1 HBAR reserve, or the schedule cannot be created, the buyer is refunded straight away. If the outcome is unknown, the escrow waits for reconcile instead, because a direct refund could pay twice.

## ENS

A seller integrates by publishing three text records on its ENS name on Sepolia. There is no SDK on the seller side.

- `agent-context`: what the seller sells.
- `agent-endpoint[web]`: the HTTPS URL Epitropos calls.
- `eth.epitropos.promise`: a JSON object with the price, the payee's Hedera account, the promised fields, the freshness field, `maxAgeSec`, `maxLatencyMs` and `refundAfterSec`.

Epitropos reads the promise on every call. A missing, malformed or pruned promise gets `424 promise_invalid` before any money moves. You can read one yourself with the MCP tool `read_promise`, or on https://epitropos.0xprabal.com/sellers.

Reputation is written back to the seller's name as `eth.epitropos.reputation`, a record of at most 256 bytes with passes, fails, cancels, the last verdict and a status. A seller is pruned once 3 of its last 5 verdicts are a fail or a cancel, and a call to a pruned seller gets `424` with reason `pruned`. The escrow agent's ENSv2 grant lets it set that one record and nothing else on the name. Epitropos's own name, `epitropos.eth`, publishes `agent-endpoint[web]` and `agent-endpoint[mcp]`, so an agent can find the escrow and its MCP server by name.

## Tachi

When an escrow is final and its payout or refund is booked, Epitropos writes one receipt to the `VerdictReceipts` contract on Bitcoin Signet, [0xba916475bc1da9e8d27c0c4c4439ded25364c28c](https://signet.tachibtcscan.com/evm/contract/0xba916475bc1da9e8d27c0c4c4439ded25364c28c). A receipt holds a digest of the escrow (payment id, verdict, reasons, outcome, price, asset, log transaction and settle transaction), the verdict code and a hash of the AI judge's decision. Anyone can rebuild the digest from the escrow API and compare.

A second receipt for the same escrow reverts with `AlreadyRecorded`, so a verdict cannot be rewritten. The live run has both: the first pass's [receipt](https://signet.tachibtcscan.com/tx/49c8f1f8df1a6cf209c480423e94ff84a84b3700e9301acb1f9ad15494803aeb) and the [rejected second write](https://signet.tachibtcscan.com/tx/6d4f9c6e41a16c4bc68c6569d0a4a201449e48d37ac951c97611f3e7b709176c). `GET /api/receipt/<escrowId>` checks a receipt against the contract.

## Economic model

The fee is the seller's commission on a sale, so only a pass pays it.

| Outcome                               | Buyer                                      | Seller                      | Epitropos                                |
| ------------------------------------- | ------------------------------------------ | --------------------------- | ---------------------------------------- |
| Pass                                  | pays the price                             | gets the price less the fee | keeps 3% of the price, at least 0.5 HBAR |
| Fail (stale, missing field, too slow) | gets the full price back from the schedule | nothing                     | nothing                                  |
| AI judge cancel                       | gets the full price back at once           | nothing                     | nothing                                  |

The buyer never pays for a seller's bad answer. At the demo price of 15 HBAR, 3% is 0.45 HBAR, so the 0.5 HBAR floor applies and the seller gets 14.5 HBAR.

One check costs the escrow about 0.23 to 0.26 HBAR in Hedera fees whatever the price, and most of that is the `ScheduleCreate`. A failed check earns nothing, so the passes have to pay for the fails. At 0.5 HBAR per pass, the books break even when about half the checks pass.

The live run on 6 Dec 2026 ([`docs/proof.md`](docs/proof.md)) had 9 calls: 6 passes, 2 fails and 1 judge cancel.

|                                | HBAR  |
| ------------------------------ | ----- |
| Fee income (6 passes x 0.5)    | 3.00  |
| Hedera fees paid by the escrow | 1.59  |
| AI judge inference             | 0.013 |
| Net                            | +1.40 |

Outside income counts only fees from payers that are not on my `BUILDER_ACCOUNTS` list. Those 9 payments came from my own buyer account, so they count toward the net but not toward outside income.

Other accounts have paid for calls since then. I read the ledger again at 10:26 UTC the same day:

|                                               | HBAR  |
| --------------------------------------------- | ----- |
| Fee income, all payers                        | 11.50 |
| Fee income from 16 accounts that are not mine | 8.50  |
| Hedera fees paid by the escrow                | 6.72  |
| AI judge inference                            | 0.051 |
| Net                                           | +4.72 |

One of those outside calls: account `0.0.11745374` [paid 15 HBAR](https://hashscan.io/testnet/transaction/0.0.9185802-1796541140-582627794), the check passed, and the escrow [paid the seller and kept 0.5 HBAR](https://hashscan.io/testnet/transaction/0.0.11732176-1796541142-621585111). The ledger page shows both figures live, recomputed from the rows.

## Check it yourself

Ask for a paid call without paying. The answer is `402` with the price, the network and the escrow account:

```sh
curl -s https://epitropos.0xprabal.com/api/call/weather.epitropos.eth
```

Read the first pass of the live run, with its schedule, the delete (`cancel`), the payout, the HCS log message and the Signet receipt:

```sh
curl -s "https://epitropos.0xprabal.com/api/escrow/0.0.9185802@1796527550.027777464"
curl -s "https://epitropos.0xprabal.com/api/receipt/0.0.9185802@1796527550.027777464"
```

Read a seller's promise from ENS through the MCP server:

```sh
curl -s -X POST https://epitropos.0xprabal.com/api/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"read_promise","arguments":{"name":"weather.epitropos.eth"}}}'
```

Then open any link in [`docs/proof.md`](docs/proof.md) on HashScan or the Tachi explorer.

## Run locally

You need [Bun](https://bun.sh) 1.3.14 and, for the contract, [Foundry](https://getfoundry.sh).

```sh
git clone https://github.com/alienx5499/Epitropos.git
cd Epitropos
bun install
bun run check
```

`bun run check` runs Biome, the TypeScript build and every test. No env file is needed for it.

To run your own escrow, copy `.env.example` to `.env` and fill it in. Each value is described in the file: the escrow's Hedera testnet account and key, a buyer account, a Sepolia RPC URL, a Neon `DATABASE_URL` and `APP_URL`. Then create the HCS topic and the tables, and start the site:

```sh
RUN_LIVE=1 bun --env-file=.env scripts/create-topic.ts
RUN_LIVE=1 bun --env-file=.env scripts/migrate.ts
cd apps/web && bun run dev
```

Without `DATABASE_URL` the site keeps escrows in memory.

## Use it from your agent

### SDK

The SDK is not on npm yet, so install it from a clone:

```sh
git clone https://github.com/alienx5499/Epitropos epitropos
(cd epitropos/packages/sdk && bun install)
bun add ./epitropos/packages/sdk @x402/hedera @hiero-ledger/sdk
```

```ts
import { createProtectedFetch } from "@epitropos/sdk";
import { PrivateKey } from "@hiero-ledger/sdk";
import { createClientHederaSigner } from "@x402/hedera";

const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(key), {
  network: "hedera:testnet",
});
const protectedFetch = createProtectedFetch({
  signer,
  network: "hedera:testnet",
  ensRpcUrl: sepoliaRpcUrl,
});
const r = await protectedFetch("weather.epitropos.eth");
console.log(r.verdict, r.paymentTx, r.answer);
```

You bring the signer, so the key stays yours. The verdict is one of `pass`, `fail`, `cancelled_by_agent`, `held`, `refunded` or `unknown`. The SDK never signs a payment above `maxTinybars`, 20 HBAR by default. More in [`packages/sdk/README.md`](packages/sdk/README.md).

### Run a buyer agent

The buyer agent in this repo pays one seller from your own testnet account. Put `BUYER_ACCOUNT_ID` and `BUYER_PRIVATE_KEY` (ECDSA) in an env file, then run:

```sh
RUN_LIVE=1 bun --env-file=<path> apps/agent/src/main.ts --seller weather.epitropos.eth --via https://epitropos.0xprabal.com/api/call/
```

### MCP

The MCP server at `https://epitropos.0xprabal.com/api/mcp` is read-only. Its four tools are `read_promise`, `quote_call`, `get_escrow` and `ledger_totals`, and none of them moves money or needs a key. Setup and examples are in [`docs/mcp.md`](docs/mcp.md).

## Tests

```sh
bun run check
```

The latest run: 793 tests across 106 files, 790 passing and 3 skipped. The skipped ones call live Hedera, ENS and Tachi and run only with `RUN_LIVE=1`. The contract has its own Foundry tests (`cd contracts && forge test`).

CI runs in stages. Lint, typecheck, the contract checks, a security job and a workflow lint run side by side. Tests, the build and the bundle check start once lint and typecheck pass, and a final job waits for all of them. No CI job reads a secret.

Benchmarks are in [`docs/proof.md`](docs/proof.md#benchmarks).

## Limits

- Testnet only: Hedera testnet and Sepolia.
- The x402 `payment-identifier` extension is not supported yet. Retries are safe only for the same signed payment, so a buyer that times out and pays again with a new transaction opens a second escrow and is charged again.
- A held escrow (above 50 HBAR, or not in HBAR) has no approval path in the code. It waits, and the scheduled refund ends it.
- The AI judge fails open. If it is down, a passing answer is paid on the rules alone. The most a wrong cancel costs is an early refund to the buyer.
- A few rare cases, such as an open escrow found within 20 seconds of its expiry, are left for a person on purpose, because only the transaction history can say what landed.
- The ENS promise and reputation records follow a draft standard on a test deployment.

The full list is in [`docs/spec.md`](docs/spec.md#known-limits).

## What's next

A seller bond. The seller stakes a deposit, and a failed check takes its cost from the seller's deposit instead of from Epitropos. Then a bad seller pays for its own failures, and the escrow no longer needs half the checks to pass to break even.

## Docs

- [`docs/proof.md`](docs/proof.md): the live run, every HashScan and Signet link, and benchmarks
- [`docs/spec.md`](docs/spec.md): how the escrow behaves, state by state
- [`docs/mcp.md`](docs/mcp.md): the MCP server
- [`docs/AI_USE.md`](docs/AI_USE.md): what I decided and where AI helped

## License

MIT. See [LICENSE](LICENSE).
