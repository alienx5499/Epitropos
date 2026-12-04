import {
  type AgentDeps,
  type CheckLog,
  type EscrowStore,
  MemoryEscrowStore,
  RELEASE_POLICY,
  type ReceiptLedger,
  reconcileRefunds,
  recordReceipts,
  recoverAgentCancels,
  recoverOpened,
  recoverPayouts,
  refundExpiredOpened,
  retryCheckLogs,
  retryReputations,
} from "@epitropos/escrow";
import {
  CoinGeckoRate,
  GroqJudge,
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
  TachiReceipts,
  tachiKey,
  tachiRpc,
  x402OrgFacilitator,
} from "@epitropos/escrow/infrastructure";
import { Permanent, parseAccountId, required, SystemClock } from "@epitropos/shared-kernel";
import { demoRunner } from "./demo.ts";
import { demoBuyer } from "./demo-buyer.ts";
import { demoSellers, quoteDirectory } from "./directory.ts";
import type { PaidCallDeps } from "./paid-call.ts";
import { type Step, throttledSteps } from "./reconcile.ts";
import { reputationMirror } from "./reputation.ts";

const need = (name: string): string => required(name, process.env[name]);

// Before the topic exists every verdict is still made, and marked logPending until it does.
const noTopic: CheckLog = {
  append: async () => {
    throw new Permanent("HCS_TOPIC_ID is not set");
  },
};

// Bitcoin Signet receipts are on only when all three TACHI_* vars are set; otherwise they are off
// and nothing else changes.
const receipts = (): { ledger: ReceiptLedger; contract: string } | null => {
  const {
    TACHI_PRIVATE_KEY: pk,
    TACHI_RPC_URL: url,
    TACHI_RECEIPTS_ADDRESS: contract,
  } = process.env;
  if (!pk || !url || !contract) return null;
  let key: ReturnType<typeof tachiKey>;
  try {
    key = tachiKey(pk);
  } catch {
    // The error text could echo the key, so it is not logged.
    console.warn("TACHI_PRIVATE_KEY is not a valid key, receipts are off");
    return null;
  }
  return { ledger: new TachiReceipts({ rpc: tachiRpc(url), key, contract }), contract };
};

const price = (name: string, fallback: number): number => {
  const raw = process.env[name];
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= 0 ? n : fallback;
};

// The AI judge is on only when GROQ_API_KEY is set; otherwise every payment follows the
// deterministic path alone, still under the release policy. The key goes straight into the adapter and is never logged.
// Defaults are Groq's price for the default model, in dollars per million tokens.
const agent = (): AgentDeps | undefined => {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return undefined;
  return {
    judge: new GroqJudge({
      apiKey,
      model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
      inUsdPerMTok: price("GROQ_PRICE_IN_USD_PER_MTOK", 0.17),
      outUsdPerMTok: price("GROQ_PRICE_OUT_USD_PER_MTOK", 0.36),
    }),
    rate: new CoinGeckoRate(),
  };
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
  const ensMirror = reputationMirror();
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
    balance: mirror,
    checkLog: topic ? new HederaHcs(runner, topic) : noTopic,
    directory: quoteDirectory(store),
    gateway: x402OrgFacilitator(escrow),
    seller: new SellerClient({ allowLocal }),
    agent: agent(),
    policy: RELEASE_POLICY,
    reputationMirror: ensMirror ?? undefined,
  };
  // Parsed like every other account id, so a checksummed id pasted from HashPack still matches the
  // plain id payments carry; a typo fails at startup instead of counting as outside income.
  const builders = new Set<string>(
    (process.env.BUILDER_ACCOUNTS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map(parseAccountId),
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
  return {
    deps,
    mirror,
    builders,
    escrow,
    topic: topic ?? null,
    runDemo,
    receipts: receipts(),
    reputationMirror: ensMirror,
  };
};

let built: ReturnType<typeof build> | null = null;

// One Hedera client, viem client and store per warm function, never one per request.
export const app = () => {
  built ??= build();
  return built;
};

// For after(): keeps a serverless function alive until queued ENS reputation mirror writes finish.
export const reputationSettled = (): Promise<void> =>
  built?.reputationMirror?.settled() ?? Promise.resolve();

// Pages call this before reading, so refunds Hedera ran by itself show up without a cron job, and
// a seller whose payout failed after the refund schedule was deleted still gets paid, and check
// log entries HCS refused earlier are written, and final outcomes get their Signet receipt.
export const reconcileNow = throttledSteps(() => {
  const { deps, mirror, receipts } = app();
  const steps: Step[] = [
    // First, so an open that stopped half way gets its refund clock before anything else.
    ["opens", () => recoverOpened(deps, 50)],
    // Opens that expired without a clock, which recoverOpened leaves alone, are refunded directly.
    [
      "expired opens",
      () =>
        refundExpiredOpened(
          {
            store: deps.store,
            payouts: deps.payouts,
            history: mirror,
            schedules: mirror,
            clock: deps.clock,
          },
          50,
        ),
    ],
    [
      "refunds",
      () =>
        reconcileRefunds(
          {
            store: deps.store,
            statusReader: mirror,
            feeReader: mirror,
            clock: deps.clock,
            reputationMirror: deps.reputationMirror,
          },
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
            reputationMirror: deps.reputationMirror,
          },
          50,
        ),
    ],
    [
      "agent cancels",
      () =>
        recoverAgentCancels(
          {
            store: deps.store,
            refundClock: deps.refundClock,
            payouts: deps.payouts,
            history: mirror,
            statusReader: mirror,
            clock: deps.clock,
            reputationMirror: deps.reputationMirror,
          },
          50,
        ),
    ],
    ["check logs", () => retryCheckLogs({ store: deps.store, checkLog: deps.checkLog }, 5)],
    ["reputation", () => retryReputations(deps, 20)],
  ];
  // Last, so escrows the steps above just made final get their receipt in the same run.
  if (receipts) {
    const receiptLedger = receipts.ledger;
    steps.push(["receipts", () => recordReceipts({ store: deps.store, receiptLedger })]);
  }
  return steps;
}, 10_000);

// A reconcile run can finish escrows, so the mirror writes it queues are waited on after it.
export const reconcileThenSettle = async (): Promise<void> => {
  await reconcileNow();
  await reputationSettled();
};
