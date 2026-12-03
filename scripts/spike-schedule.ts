// Live proof of the refund clock on testnet: cancel before expiry, fire on its own, refuse a
// delete after firing, and dedupe an identical schedule. Moves 0.1 HBAR escrow -> buyer once.
// Run: RUN_LIVE=1 bun --env-file=<path to .env> scripts/spike-schedule.ts

import type { ScheduleStatusReader } from "@epitropos/escrow";
import {
  HederaSchedule,
  hederaClient,
  hederaRunner,
  parseKey,
} from "@epitropos/escrow/infrastructure";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import { hashscanTx, need } from "./env.ts";

if (process.env.RUN_LIVE !== "1") throw new Error("set RUN_LIVE=1 to send testnet transactions");

const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";
type MirrorSchedule = { executed_timestamp: string | null; deleted: boolean };

const mirror: ScheduleStatusReader = {
  async statuses(ids) {
    const out = new Map();
    for (const id of ids) {
      const res = await fetch(`${MIRROR}/schedules/${id}`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) continue;
      const s = (await res.json()) as MirrorSchedule;
      const at = s.executed_timestamp;
      out.set(id, {
        executedAt: at ? new Date(Number(at) * 1000) : null,
        deleted: s.deleted,
        txId: at,
      });
    }
    return out;
  },
};

const escrow = need("ESCROW_ACCOUNT_ID");
const key = need("ESCROW_PRIVATE_KEY");
const client = hederaClient(escrow, key);
const clock = new HederaSchedule(
  hederaRunner(client),
  escrow,
  parseKey(process.env.ESCROW_ADMIN_KEY || key),
  mirror,
);
const buyer = parseAccountId(need("BUYER_ACCOUNT_ID"));
const amount = tinybar(10_000_000n);
const input = (n: number, sec: number) => ({
  paymentId: parsePaymentId(`${escrow}@${Math.floor(Date.now() / 1000)}.${n}`),
  buyer,
  amount,
  expiresAt: new Date(Date.now() + sec * 1000),
});
const log = (step: string, msg: string) => console.log(`${step}  ${msg}`);

try {
  const fire = input(2, 120);
  const s2 = await clock.start(fire);
  log("fire", `schedule ${s2.scheduleId} created ${hashscanTx(s2.txId)}`);

  const s1 = await clock.start(input(1, 150));
  log("cancel", `schedule ${s1.scheduleId} created ${hashscanTx(s1.txId)}`);
  const c1 = await clock.cancel(s1.scheduleId);
  log(
    "cancel",
    c1.result === "cancelled" ? `deleted ${hashscanTx(c1.txId)}` : "ALREADY EXECUTED (unexpected)",
  );

  const dup = input(4, 150);
  const a = await clock.start(dup);
  const b = await clock.start(dup);
  log(
    "identical",
    `first ${a.scheduleId}, second ${b.scheduleId}, same=${a.scheduleId === b.scheduleId}`,
  );
  await clock.cancel(a.scheduleId);

  log("fire", "waiting for the refund to run by itself (about 2 minutes)");
  const deadline = fire.expiresAt.getTime() + 60_000;
  let executedAt: Date | null = null;
  while (!executedAt && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 5000));
    executedAt = (await mirror.statuses([s2.scheduleId])).get(s2.scheduleId)?.executedAt ?? null;
  }
  if (!executedAt) throw new Error("refund did not run within 60 s after expiry");
  log(
    "fire",
    `executed ${(executedAt.getTime() - fire.expiresAt.getTime()) / 1000} s after expiry`,
  );
  const late = await clock.cancel(s2.scheduleId);
  log("late delete", `result ${late.result} (expected already_executed)`);
} finally {
  client.close();
}
