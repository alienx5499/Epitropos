import { describe, expect, test } from "bun:test";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { hederaClient, hederaRunner, parseKey } from "../../src/infrastructure/hedera/client.ts";
import { HederaSchedule } from "../../src/infrastructure/hedera/hedera-schedule.ts";

const live = process.env.RUN_LIVE === "1";

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`missing env var ${name}`);
  return v;
};

describe.skipIf(!live)("refund clock on testnet (live)", () => {
  test("a 120 s refund schedule can be started and cancelled", async () => {
    const escrow = need("ESCROW_ACCOUNT_ID");
    const key = need("ESCROW_PRIVATE_KEY");
    const client = hederaClient(escrow, key);
    const noMirror = { statuses: async () => new Map() };
    const clock = new HederaSchedule(hederaRunner(client), escrow, parseKey(key), noMirror);
    try {
      const started = await clock.start({
        paymentId: parsePaymentId(`${escrow}@${Math.floor(Date.now() / 1000)}.7`),
        buyer: parseAccountId(need("BUYER_ACCOUNT_ID")),
        amount: tinybar(10_000_000n),
        expiresAt: new Date(Date.now() + 120_000),
      });
      expect(started.scheduleId).toMatch(/^0\.0\.\d+$/);
      const cancelled = await clock.cancel(started.scheduleId);
      expect(cancelled.result).toBe("cancelled");
      console.log(`schedule ${started.scheduleId} create ${started.txId}`);
    } finally {
      client.close();
    }
  }, 60_000);
});
