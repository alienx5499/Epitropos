import {
  type CheckLog,
  type EscrowStore,
  MemoryEscrowStore,
  reconcileRefunds,
  recoverPayouts,
  retryCheckLogs,
} from "@epitropos/escrow";
import {
  EnsResolver,
  HederaBalance,
  HederaHcs,
  HederaSchedule,
  HederaTreasury,
  hederaClient,
  hederaRunner,
  MirrorNode,
  neonSql,
  PostgresEscrowStore,
  parseKey,
  SellerClient,
  viemTextReader,
  x402OrgFacilitator,
} from "@epitropos/escrow/infrastructure";
import { Permanent, SystemClock } from "@epitropos/shared-kernel";
import { demoRunner } from "./demo.ts";
import { demoBuyer } from "./demo-buyer.ts";
import type { PaidCallDeps } from "./paid-call.ts";
import { throttledSteps } from "./reconcile.ts";

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`missing env var ${name}`);
  return v;
};

// Before the topic exists every verdict is still made, and marked logPending until it does.
const noTopic: CheckLog = {
  append: async () => {
    throw new Permanent("HCS_TOPIC_ID is not set");
  },
};

// The two ENS names the demo buttons pay; set per deployment, read live from Sepolia when used.
export const demoSellers = () => ({
  good: process.env.DEMO_GOOD_SELLER || "weather.epitropos.eth",
  stale: process.env.DEMO_STALE_SELLER || "stale.epitropos.eth",
});

let ens: EnsResolver | null = null;

// Needs only the public Sepolia RPC, so pages can show live promises without any Hedera key.
export const directory = (): EnsResolver => {
  // Local sellers on http://localhost are for a laptop demo only, never on a deployment.
  const allowLocal = process.env.ALLOW_LOCAL_SELLERS === "1" && !process.env.VERCEL;
  ens ??= new EnsResolver(viemTextReader(need("SEPOLIA_RPC_URL")), SystemClock, { allowLocal });
  return ens;
};

const build = () => {
  const escrow = need("ESCROW_ACCOUNT_ID");
  const key = need("ESCROW_PRIVATE_KEY");
  const client = hederaClient(escrow, key);
  const runner = hederaRunner(client);
  const mirror = new MirrorNode(escrow);
  const store: EscrowStore = process.env.DATABASE_URL
    ? new PostgresEscrowStore(neonSql(process.env.DATABASE_URL))
    : new MemoryEscrowStore();
  // Local sellers on http://localhost are for a laptop demo only, never on a deployment.
  const allowLocal = process.env.ALLOW_LOCAL_SELLERS === "1" && !process.env.VERCEL;
  const topic = process.env.HCS_TOPIC_ID;
  const deps: PaidCallDeps = {
    store,
    clock: SystemClock,
    refundClock: new HederaSchedule(
      runner,
      escrow,
      parseKey(process.env.ESCROW_ADMIN_KEY || key),
      mirror,
    ),
    payouts: new HederaTreasury(runner, escrow),
    balance: new HederaBalance(client, escrow),
    checkLog: topic ? new HederaHcs(runner, topic) : noTopic,
    directory: directory(),
    gateway: x402OrgFacilitator(escrow),
    seller: new SellerClient({ allowLocal }),
  };
  const builders = new Set(
    (process.env.BUILDER_ACCOUNTS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const sellers = demoSellers();
  // Built on first press, so a deployment without a demo buyer still serves every other page.
  let demo: ReturnType<typeof demoRunner> | null = null;
  const runDemo = (kind: string) => {
    demo ??= demoRunner(
      demoBuyer(deps, need("BUYER_ACCOUNT_ID"), need("BUYER_PRIVATE_KEY"), "2000000000"),
      sellers,
      new URL(need("APP_URL")).origin,
    );
    return demo(kind);
  };
  return { deps, mirror, builders, escrow, topic: topic ?? null, runDemo };
};

let built: ReturnType<typeof build> | null = null;

// One Hedera client, viem client and store per warm function, never one per request.
export const app = () => {
  built ??= build();
  return built;
};

// Pages call this before reading, so refunds Hedera ran by itself show up without a cron job, and
// a seller whose payout failed after the refund schedule was deleted still gets paid, and check
// log entries HCS refused earlier are written.
export const reconcileNow = throttledSteps(() => {
  const { deps, mirror } = app();
  return [
    [
      "refunds",
      () =>
        reconcileRefunds(
          { store: deps.store, statusReader: mirror, feeReader: mirror, clock: deps.clock },
          50,
        ),
    ],
    [
      "payouts",
      () =>
        recoverPayouts(
          {
            store: deps.store,
            statusReader: mirror,
            history: mirror,
            payouts: deps.payouts,
            clock: deps.clock,
          },
          50,
        ),
    ],
    ["check logs", () => retryCheckLogs({ store: deps.store, checkLog: deps.checkLog }, 5)],
  ];
}, 10_000);
