// Rebuilds escrow rows from the Hedera mirror alone: the payment, the refund schedule by its memo,
// the payout or refund by its memo and the verdict from the check log. Never overwrites a row.
// Dry run (prints what it would write and any conflict, writes nothing):
//   bun --env-file=<path to .env> scripts/rebuild-from-chain.ts [--hours 24 | --from <ISO> --until <ISO>]
// Write the missing rows (Prabal only):
//   RUN_LIVE=1 bun --env-file=<path to .env> scripts/rebuild-from-chain.ts --send
// Needs ESCROW_ACCOUNT_ID, HCS_TOPIC_ID and DATABASE_URL. Prints only ids, amounts and links.
import { planRebuild, type RebuildPlan } from "@epitropos/escrow";
import {
  MirrorAudit,
  MirrorHistory,
  MirrorNode,
  neonSql,
  PostgresEscrowStore,
} from "@epitropos/escrow/infrastructure";
import { formatHbar, hashscanTx } from "@epitropos/shared-kernel";
import { need } from "./env.ts";

const args = process.argv.slice(2);
const send = args.includes("--send");
if (send && process.env.RUN_LIVE !== "1") throw new Error("set RUN_LIVE=1 with --send to write");

const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const date = (name: string, fallback: Date) => {
  const raw = flag(name);
  if (raw === undefined) return fallback;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) throw new Error(`${name} is not a date`);
  return d;
};

const now = new Date();
const hours = Number(flag("--hours") ?? "24");
if (!(hours > 0)) throw new Error("--hours must be a positive number");
const until = date("--until", now);
const from = date("--from", new Date(until.getTime() - hours * 3_600_000));
// A row is created a moment after its payment.
const MARGIN_MS = 600_000;

const escrow = need("ESCROW_ACCOUNT_ID");
const topic = need("HCS_TOPIC_ID");
const store = new PostgresEscrowStore(neonSql(need("DATABASE_URL")));
const node = new MirrorNode(escrow);
const history = new MirrorHistory(escrow, node);
// Payouts, refunds and verdicts land after the payment, so they are read up to now.
const later = { from, until: now };

const [payments, schedules, debits, verdicts, existing] = await Promise.all([
  new MirrorAudit(escrow, node).incoming({ from, until }),
  history.schedules(from),
  history.debits(later),
  history.verdicts(topic, later),
  store.listCreatedBetween(
    new Date(from.getTime() - MARGIN_MS),
    new Date(until.getTime() + MARGIN_MS),
    5000,
  ),
]);
const cut = [
  payments.truncated && "payments",
  schedules.truncated && "schedules",
  debits.truncated && "transfers",
  verdicts.truncated && "check log",
].filter(Boolean);
console.log(`window ${from.toISOString()} to ${until.toISOString()}, escrow ${escrow}`);
if (cut.length > 0)
  console.log(`not every page was read for: ${cut.join(", ")}; use a smaller window`);
if (verdicts.unreadable > 0)
  console.log(`${verdicts.unreadable} check log message(s) were not verdicts`);

const plans = planRebuild(
  {
    payments: payments.transfers,
    schedules: schedules.items,
    debits: debits.items,
    verdicts: verdicts.items,
  },
  existing,
);
const amount = (p: RebuildPlan) => {
  const price = p.escrow?.price;
  if (!price) return "";
  return price.asset === "HBAR" ? `${formatHbar(price)} HBAR` : `${price.minor} ${price.asset.hts}`;
};
console.table(
  plans.map((p) => ({
    action: send && p.action === "write" ? "writing" : p.action,
    payment: p.paymentId,
    detail: p.reason,
    amount: amount(p),
    link: hashscanTx(p.paymentId),
  })),
);
const writes = plans.filter((p) => p.action === "write");
if (!send) {
  console.log(`dry run: ${writes.length} row(s) would be written. Add --send with RUN_LIVE=1.`);
} else {
  let written = 0;
  for (const p of writes) {
    if (p.escrow && (await store.insertHistoric(p.escrow))) written++;
    else console.log(`${p.paymentId} appeared meanwhile; left as stored`);
  }
  console.log(`${written} row(s) written`);
}
