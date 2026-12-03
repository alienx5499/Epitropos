// Creates the HCS topic for the check log, paid and owned by the escrow account. Run once, then
// put the printed id in .env as HCS_TOPIC_ID.
// Run: RUN_LIVE=1 bun --env-file=<path to .env> scripts/create-topic.ts
import {
  createCheckTopic,
  hederaClient,
  hederaRunner,
  parseKey,
} from "@epitropos/escrow/infrastructure";
import { need } from "./env.ts";

if (process.env.RUN_LIVE !== "1") throw new Error("set RUN_LIVE=1 to send a testnet transaction");

const client = hederaClient(need("ESCROW_ACCOUNT_ID"), need("ESCROW_PRIVATE_KEY"));
try {
  const topicId = await createCheckTopic(
    hederaRunner(client),
    parseKey(need("ESCROW_PRIVATE_KEY")),
  );
  console.log(`HCS_TOPIC_ID=${topicId}`);
  console.log(`https://hashscan.io/testnet/topic/${topicId}`);
} finally {
  client.close();
}
