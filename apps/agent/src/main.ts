// Buyer agent: pays a seller through the Epitropos escrow on Hedera testnet.
// RUN_LIVE=1 bun --env-file=<path to .env> apps/agent/src/main.ts --seller weather.epitropos.eth [--via <url>] [--max <tinybars>]
import { parseArgs } from "node:util";
import { buy } from "./buy.ts";
import { buyerDeps } from "./composition-root.ts";

const { values } = parseArgs({
  options: { seller: { type: "string" }, via: { type: "string" }, max: { type: "string" } },
});
if (!values.seller) throw new Error("usage: --seller <ens name> [--via <url>] [--max <tinybars>]");
if (process.env.RUN_LIVE !== "1") throw new Error("set RUN_LIVE=1: this pays real testnet HBAR");
// 20 HBAR unless told otherwise.
process.exit(await buy(buyerDeps(values.max ?? "2000000000", values.via), values.seller));
