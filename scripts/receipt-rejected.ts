// The rejected action for the Tachi demo: a second receipt for an escrow that already has one.
// The contract's recordOne reverts with AlreadyRecorded, so history cannot be rewritten.
// Dry run (simulates for free, sends nothing):
//   bun --env-file=<path to .env> scripts/receipt-rejected.ts --payment <escrow id> --dry-run
// Send it, so the failed tx is on the explorer (Prabal only, costs at most 100 sats of gas):
//   RUN_LIVE=1 bun --env-file=<path to .env> scripts/receipt-rejected.ts --payment <escrow id>

import {
  broadcastEvm,
  callTx,
  RECEIPTS_ABI,
  tachiKey,
  tachiReceiptReader,
  tachiRpc,
  VERDICT_CODES,
} from "@epitropos/escrow/infrastructure";
import { parsePaymentId, tachiscanTx } from "@epitropos/shared-kernel";
import { encodeFunctionData, type Hex } from "viem";
import { need } from "./env.ts";
import { rejectArgs, revertReason } from "./receipts-contract.ts";

// recordOne stops at the AlreadyRecorded check, well under this.
const GAS_LIMIT = 100_000n;

const args = rejectArgs(process.argv.slice(2), process.env);
const mode = args.mode;
const paymentId = parsePaymentId(args.paymentId);
const key = tachiKey(need("TACHI_PRIVATE_KEY"));
const url = need("TACHI_RPC_URL");
const contract = need("TACHI_RECEIPTS_ADDRESS");
const rpc = tachiRpc(url);

const existing = await tachiReceiptReader(url, contract).read(paymentId);
if (!existing)
  throw new Error(`${paymentId} has no receipt yet, so a second one would be accepted`);
console.log(`existing receipt: ${existing.verdict}, digest ${existing.digest}`);

// The same escrow id again; the contract refuses it whatever the other fields say.
const data = encodeFunctionData({
  abi: RECEIPTS_ABI,
  functionName: "recordOne",
  args: [
    {
      paymentId,
      verdict: VERDICT_CODES[existing.verdict],
      digest: existing.digest as Hex,
      decisionHash: existing.decisionHash as Hex,
    },
  ],
});

const sim = await rpc.evmCall({ from: key.address, to: contract, data });
console.log(
  `simulated: ${sim.status === 1 ? "accepted (unexpected)" : `rejected, ${revertReason(sim.return_data, sim.error)}`}`,
);
if (sim.status === 1) throw new Error("the contract accepted a second receipt; not sending");

if (mode === "dry") {
  console.log(
    "dry run: nothing sent. Set RUN_LIVE=1 without --dry-run to put the rejection on chain.",
  );
} else {
  const { hash, receipt } = await broadcastEvm(rpc, key, GAS_LIMIT, callTx(contract, data));
  console.log(
    `on chain: status ${receipt.status}, ${revertReason(receipt.return_data, receipt.error)}`,
  );
  console.log(`rejected tx: ${tachiscanTx(hash)}`);
}
