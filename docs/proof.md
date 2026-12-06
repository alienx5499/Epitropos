# Proof

On 6 Dec 2026, between 03:25 and 03:27 UTC, I made nine paid calls on Hedera testnet against the deployed site https://epitropos.0xprabal.com. I wiped the database just before, so the ledger holds only this run.

Six calls got a good answer, and each seller was paid the price less the fee. Two sellers broke their promise, one with a stale answer and one with no answer in time. For those two I sent nothing: the refund schedules created at payment time ran on their own at expiry and returned the full 15 HBAR. One answer passed every rule but carried a wrong rate, and the AI judge cancelled it and refunded the buyer at once. At the end the escrow had earned more in fees than it paid in Hedera fees and inference, and the first pass had a receipt on Bitcoin Signet that the contract refused to overwrite.

Every claim above has a link below.

## Accounts

| What | Id |
| --- | --- |
| Escrow account (earns the fee, pays its own Hedera fees) | [0.0.11732176](https://hashscan.io/testnet/account/0.0.11732176) |
| HCS check log topic (one message per check) | [0.0.11747445](https://hashscan.io/testnet/topic/0.0.11747445) |
| Tachi VerdictReceipts contract (Bitcoin Signet) | [0xba916475bc1da9e8d27c0c4c4439ded25364c28c](https://signet.tachibtcscan.com/evm/contract/0xba916475bc1da9e8d27c0c4c4439ded25364c28c) |

## One run, every outcome

Each call paid 15 HBAR. A pass pays the seller the price less a 3% fee (at least 0.5 HBAR). A fail or a judge cancel returns the full 15 HBAR.

| # | Seller | Outcome | Paid in | Money out |
| --- | --- | --- | --- | --- |
| 1 | `weather.epitropos.eth` | pass, seller paid | [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796527550-027777464) | [payout](https://hashscan.io/testnet/transaction/0.0.11732176-1796527552-278712912) |
| 2 | `stale.epitropos.eth` | fail (stale), scheduled refund ran by itself | [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796527554-189332696) | [schedule 0.0.11755945](https://hashscan.io/testnet/schedule/0.0.11755945) |
| 3 | `weather.epitropos.eth` | pass, seller paid | [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796527562-858348326) | [payout](https://hashscan.io/testnet/transaction/0.0.11732176-1796527562-992050087) |
| 4 | `sus.epitropos.eth` | AI judge cancelled, refunded at once | [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796527566-568252114) | [refund](https://hashscan.io/testnet/transaction/0.0.11732176-1796527568-246771079) |
| 5 | `weather.epitropos.eth` | pass, seller paid | [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796527574-652544241) | [payout](https://hashscan.io/testnet/transaction/0.0.11732176-1796527575-525535639) |
| 6 | `silent.epitropos.eth` | fail (too slow), scheduled refund ran by itself | [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796527581-206891371) | [schedule 0.0.11755951](https://hashscan.io/testnet/schedule/0.0.11755951) |
| 7 | `weather.epitropos.eth` | pass, seller paid | [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796527588-731239733) | [payout](https://hashscan.io/testnet/transaction/0.0.11732176-1796527591-112412620) |
| 8 | `weather.epitropos.eth` | pass, seller paid | [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796527593-612490132) | [payout](https://hashscan.io/testnet/transaction/0.0.11732176-1796527596-053906044) |
| 9 | `weather.epitropos.eth` | pass, seller paid | [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796527599-028031580) | [payout](https://hashscan.io/testnet/transaction/0.0.11732176-1796527601-962555290) |

Rows 2 and 6 are the core promise. I sent nothing for them, and Hedera ran the refund schedule at expiry.

## The ledger after the run

I read these from https://epitropos.0xprabal.com/ledger at 03:35 UTC, while the last Hedera fees were still being booked:

| | HBAR |
| --- | --- |
| Fee income (6 passes x 0.5) | 3.00 |
| Hedera fees paid by the escrow | 1.59 |
| AI judge inference | 0.013 |
| Net | +1.40 |

The page itself is the live figure, recomputed from the rows. These 9 payments came from my own buyer account, so they do not count as outside income. That line only counts payers that are not mine.

## Outside payers

After that run, accounts that are not mine paid for calls. I read the ledger again at 10:26 UTC on 6 Dec 2026:

| | HBAR |
| --- | --- |
| Fee income, all payers | 11.50 |
| Fee income from 16 outside accounts | 8.50 |
| Hedera fees paid by the escrow | 6.72 |
| AI judge inference | 0.051 |
| Net | +4.72 |

The 16 accounts are listed under `totals.outsidePayers` at https://epitropos.0xprabal.com/api/ledger. One example: account `0.0.11745374` made this [payment](https://hashscan.io/testnet/transaction/0.0.9185802-1796541140-582627794), the check passed, and this is the [payout](https://hashscan.io/testnet/transaction/0.0.11732176-1796541142-621585111) that paid the seller 14.5 HBAR and left 0.5 HBAR with the escrow.

## Bitcoin receipts (Tachi)

The first pass has its verdict receipt on Bitcoin Signet: [receipt tx](https://signet.tachibtcscan.com/tx/49c8f1f8df1a6cf209c480423e94ff84a84b3700e9301acb1f9ad15494803aeb).

A second receipt for the same escrow is refused by the contract with `AlreadyRecorded`, so a verdict cannot be rewritten: [rejected tx](https://signet.tachibtcscan.com/tx/6d4f9c6e41a16c4bc68c6569d0a4a201449e48d37ac951c97611f3e7b709176c).

## Benchmarks

Pure code, `bun scripts/bench-judge.ts` on an Apple Silicon laptop, Bun 1.3.14. Target for `judge`: p50 under 50 microseconds.

```
judge, microseconds per answer (each sample is the mean of 10,000 answers)
metric          n        p50        p95        min        max
judge           5      0.193      0.322      0.178      0.322

ledger totals, ms for the whole ledger (one pass, Set lookup)
metric          n        p50        p95        min        max
totals 1k       5      0.051      0.187      0.044      0.187
totals 10k      5      0.229      0.809      0.212      0.809
totals 100k     5      2.381      2.841      1.740      2.841
```

Totals grow linearly with ledger size (one pass, Set lookup).
