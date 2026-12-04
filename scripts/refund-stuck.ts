// Refunds escrows left opened past expiry with no refund schedule (the balance query outage of
// 4 Dec), after checking on the mirror that no schedule, refund or payout exists for each.
// Dry run (lists each stuck escrow and what it would do, sends nothing):
//   bun --env-file=<path to .env> scripts/refund-stuck.ts
// Send (Prabal only):
//   RUN_LIVE=1 bun --env-file=<path to .env> scripts/refund-stuck.ts --send
// Needs ESCROW_ACCOUNT_ID, ESCROW_PRIVATE_KEY and DATABASE_URL. Prints only ids, amounts and links.
import {
  type ExpiredPlan,
  planExpiredOpened,
  type RefundExpiredDeps,
  refundExpiredOpened,
} from "@epitropos/escrow";
import {
  HederaTreasury,
  hederaClient,
  hederaRunner,
  MirrorNode,
  neonSql,
  PostgresEscrowStore,
} from "@epitropos/escrow/infrastructure";
import {
  formatHbar,
  hashscanSchedule,
  hashscanTx,
  Permanent,
  SystemClock,
} from "@epitropos/shared-kernel";
import { need } from "./env.ts";

const send = process.argv.includes("--send");
if (send && process.env.RUN_LIVE !== "1") throw new Error("set RUN_LIVE=1 with --send to refund");

const LIMIT = 200;
const escrow = need("ESCROW_ACCOUNT_ID");
const key = need("ESCROW_PRIVATE_KEY");
const mirror = new MirrorNode(escrow);
const client = send ? hederaClient(escrow, key) : null;
const deps: RefundExpiredDeps = {
  store: new PostgresEscrowStore(neonSql(need("DATABASE_URL"))),
  payouts: client
    ? new HederaTreasury(hederaRunner(client), escrow)
    : {
        pay: async () => {
          throw new Permanent("dry run never pays");
        },
      },
  history: mirror,
  schedules: mirror,
  clock: SystemClock,
};

const age = (from: Date) => `${Math.round((Date.now() - from.getTime()) / 60_000)} min`;

const describe = (p: ExpiredPlan): string => {
  if (p.action === "refund") return `refund ${formatHbar(p.escrow.price)} HBAR to the payer`;
  if (p.action === "book") return `book the refund already sent: ${hashscanTx(p.sent)}`;
  // A schedule id in the reason gets its link; mirror error text is not printed.
  const schedule = p.reason.match(/^schedule (\S+)/)?.[1];
  if (schedule) return `skip, schedule exists: ${hashscanSchedule(schedule)}`;
  const payout = p.reason.match(/^payout (\S+)/)?.[1];
  return payout ? `skip, payout sent: ${hashscanTx(payout)}` : "skip, mirror could not tell";
};

try {
  const plans = await planExpiredOpened(deps, LIMIT);
  console.log(`${plans.length} stuck escrow(s) past expiry with no schedule or refund recorded`);
  for (const p of plans) {
    const e = p.escrow;
    console.log(
      `${e.paymentId}  payer ${e.buyer}  ${formatHbar(e.price)} HBAR  age ${age(e.createdAt)}`,
    );
    console.log(`  payment ${hashscanTx(e.paymentId)}`);
    console.log(`  ${send ? "doing" : "would"}: ${describe(p)}`);
  }
  if (!send) {
    console.log("dry run: nothing sent. Add --send with RUN_LIVE=1 to refund.");
  } else {
    const done = await refundExpiredOpened(deps, LIMIT);
    console.log(`${done} refunded`);
    for (const p of plans) {
      const after = await deps.store.get(p.escrow.paymentId);
      const tx = after?.txs.refund;
      console.log(`${p.escrow.paymentId}  ${after?.state}${tx ? `  ${hashscanTx(tx)}` : ""}`);
    }
  }
} finally {
  client?.close();
}
