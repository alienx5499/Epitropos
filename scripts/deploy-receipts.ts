// Deploys the verdict receipts contract on Tachi Bitcoin Signet; the deploying key becomes its writer.
// Build first: cd contracts && forge build
// Dry run (simulates and prices the deploy, sends nothing):
//   bun --env-file=<path to .env> scripts/deploy-receipts.ts --dry-run
// Deploy (Prabal only):
//   RUN_LIVE=1 bun --env-file=<path to .env> scripts/deploy-receipts.ts
// Needs TACHI_PRIVATE_KEY and TACHI_RPC_URL. Prints TACHI_RECEIPTS_ADDRESS for .env.
import { deployEvm, estimateEvm, tachiKey, tachiRpc } from "@epitropos/escrow/infrastructure";
import { need } from "./env.ts";
import {
  ARTIFACT,
  deployLines,
  deployMode,
  estimateLines,
  parseBytecode,
} from "./receipts-contract.ts";

const mode = deployMode(process.argv.slice(2), process.env);
const key = tachiKey(need("TACHI_PRIVATE_KEY"));
const rpc = tachiRpc(need("TACHI_RPC_URL"));
const file = Bun.file(new URL(`../${ARTIFACT}`, import.meta.url));
const initCode = parseBytecode((await file.exists()) ? await file.text() : null);

console.log(`deployer ${key.address}`);
for (const line of estimateLines(await estimateEvm(rpc, key, { data: initCode }))) {
  console.log(line);
}
if (mode === "dry") {
  console.log("dry run: nothing sent. Set RUN_LIVE=1 without --dry-run to deploy.");
} else {
  const { hash, receipt } = await deployEvm(rpc, key, initCode);
  if (!receipt.contract_address) throw new Error(`deploy ${hash} succeeded but named no contract`);
  for (const line of deployLines(receipt.contract_address, hash)) console.log(line);
}
