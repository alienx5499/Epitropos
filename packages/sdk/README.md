# @epitropos/sdk

Protect an x402 call with the Epitropos escrow in one call. Hedera testnet only.

## Quick start

```ts
// bun add @epitropos/sdk @x402/hedera @hiero-ledger/sdk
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
console.log(r.verdict, r.paymentTx, r.answer); // "pass" | "fail" | "cancelled_by_agent" | "held" | "refunded" | "unknown"
```

You bring the signer, so you bring your own Hedera key. The package never reads env.
Pass `endpoint` (the escrow URL ending in `/api/call/`) to skip the ENS lookup, or `readText`
to use your own ENS reader. Without either `endpoint` or `ensRpcUrl` the call throws.
Set `maxTinybars` to cap what one call may spend; the default is 20 HBAR.

`quote("weather.epitropos.eth", { ensRpcUrl })` reads the price and payee without paying.

## What you get back

`verdict`, `escrowId`, `paymentTx` (a HashScan link), `answer` (the seller's body as text) and
`refundNote` (set for every verdict but `pass` and `unknown`). `held` means a person must approve
the payout, or the scheduled refund returns the payment; `refunded` means the payment already went
back. `unknown` means the escrow has no verdict yet. A broken seller promise or a rejected payment throws `CallFailedError`
with the HTTP status and body. A missing ENS record throws `EndpointNotFoundError`.

## When the check fails

My escrow holds your payment until it has checked the seller's answer against the seller's ENS
promise. If the answer breaks the promise, you get the money back. The refund is a scheduled
Hedera transaction made when the payment arrives, so it fires at expiry on its own, even if
Epitropos is down.

## Fees

The escrow keeps 3% of the price (`FEE_BPS` is 300 basis points), with a floor of 0.5 HBAR
(`MIN_FEE_TINYBARS` is 50,000,000), and only when the answer passes. The seller pays it out of the
price; you pay the price. A fail or an AI judge cancel refunds you the full price.

## Testnet only

This runs on Hedera testnet with test HBAR. Do not point it at mainnet keys.
