// Publishes Epitropos on Sepolia ENSv2: a Permissioned Resolver for epitropos.eth, one subname per
// seller promise file in scripts/promises (each with its own resolver), their text records
// (ENSIP-26 agent-context and endpoints, eth.epitropos.promise), the ENSIP-31 payment-preference
// record, and a setText grant for the agent on eth.epitropos.reputation and nothing else.
// Pruning a failing seller is done by that same grant, writing status "pruned" into the record:
// the only name-scoped registry role that could remove it is unregister, which burns the name
// and cannot be undone by the owner, so the agent is not given it.
// Dry run (prints every transaction with gas, sends nothing):
//   bun --env-file=<path to .env> scripts/publish-promise.ts
// Send (Prabal only):
//   RUN_LIVE=1 bun --env-file=<path to .env> scripts/publish-promise.ts --send
// Needs SEPOLIA_PRIVATE_KEY (the wallet that owns epitropos.eth), SEPOLIA_RPC_URL,
// EPITROPOS_AGENT_ADDRESS (public address only), SELLER_ACCOUNT_ID, APP_URL; SELLER_BASE_URL
// defaults to APP_URL + "/seller".
import { readdirSync, readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, type Hex, http, isAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { publish } from "./ens-publish.ts";
import { buildRecords, escrowRecords, type PromiseFile } from "./ens-records.ts";
import { need } from "./env.ts";

const send = process.argv.includes("--send");
if (send && process.env.RUN_LIVE !== "1")
  throw new Error("set RUN_LIVE=1 with --send to write on Sepolia");

const appUrl = need("APP_URL");
const sellerBase = process.env.SELLER_BASE_URL || `${appUrl.replace(/\/$/, "")}/seller`;
const env = { payTo: need("SELLER_ACCOUNT_ID"), sellerBase };

const agent = need("EPITROPOS_AGENT_ADDRESS");
if (!isAddress(agent)) throw new Error("EPITROPOS_AGENT_ADDRESS is not an address");

const dir = new URL("./promises/", import.meta.url);
const sellers = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as PromiseFile)
  .map((f) => ({ records: buildRecords(f, env), asset: String(f.promise.asset) }));

const rawKey = need("SEPOLIA_PRIVATE_KEY");
const account = privateKeyToAccount((rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`) as Hex);
const transport = http(need("SEPOLIA_RPC_URL"), { timeout: 20_000 });
const rpc = createPublicClient({ chain: sepolia, transport });
const wallet = createWalletClient({ chain: sepolia, transport, account });

console.log(
  `${send ? "SEND" : "DRY RUN"}: ${sellers.map((s) => s.records.name).join(", ") || "no sellers"}`,
);
await publish({
  rpc,
  send,
  agent: agent as Hex,
  escrow: escrowRecords(appUrl),
  sellers,
  signer: { address: account.address, send: (tx) => wallet.sendTransaction(tx) },
  log: console.log,
});
