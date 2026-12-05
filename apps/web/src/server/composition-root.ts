import {
  type AgentDeps,
  type CheckLog,
  checkHealth,
  driftProbe,
  type EscrowStore,
  escrowAccountProbe,
  type HealthReport,
  judgeProbe,
  MemoryEscrowStore,
  RELEASE_POLICY,
  type ReceiptLedger,
  recordReceipts,
  refundsProbe,
  retryCheckLogs,
  retryReputations,
  storeProbe,
} from "@epitropos/escrow";
import {
  CoinGeckoRate,
  EnsProbe,
  GroqJudge,
  HederaHcs,
  HederaSchedule,
  HederaTreasury,
  hederaClient,
  hederaRunner,
  MemoryAuditStore,
  MirrorAudit,
  MirrorNode,
  MirrorProbe,
  neonSql,
  PostgresAuditStore,
  PostgresEscrowStore,
  parseKey,
  SellerClient,
  TachiReceipts,
  tachiKey,
  tachiProbe,
  tachiReceiptReader,
  tachiRpc,
  x402OrgFacilitator,
} from "@epitropos/escrow/infrastructure";
import {
  Permanent,
  parseAccountId,
  required,
  SystemClock,
  TtlCache,
} from "@epitropos/shared-kernel";
import { auditRunner } from "./audit.ts";
import { bearerMatches } from "./cron-auth.ts";
import { demoRunner } from "./demo.ts";
import { demoBuyer } from "./demo-buyer.ts";
import { demoSellers, directory, mirroredSellers, quoteDirectory } from "./directory.ts";
import type { PaidCallDeps } from "./paid-call.ts";
import { type Step, throttledSteps } from "./reconcile.ts";
import { healersOf, recoveries } from "./recoveries.ts";
import { reputationMirror } from "./reputation.ts";

const need = (name: string): string => required(name, process.env[name]);

// A day and an hour, so the daily cron's windows overlap and no payment falls between two runs.
const AUDIT_WINDOW_MS = 25 * 3_600_000;
// The audit reads the mirror hardest, so page visits run it at most this often per instance.
const AUDIT_EVERY_MS = 10 * 60_000;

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

// Reading receipts needs only the contract and an RPC, never the key, and no escrow config.
export const receiptReads = () => {
  const { TACHI_RPC_URL: url, TACHI_RECEIPTS_ADDRESS: contract } = process.env;
  return {
    contract: url && contract ? contract : null,
    reader: tachiReceiptReader(url ?? "http://localhost", contract ?? ""),
  };
};

// The ledger links rows to their receipts once a contract is named.
export const receiptsLinked = (): boolean => Boolean(process.env.TACHI_RECEIPTS_ADDRESS);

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
  const sql = process.env.DATABASE_URL ? neonSql(process.env.DATABASE_URL) : null;
  const store: EscrowStore = sql ? new PostgresEscrowStore(sql) : new MemoryEscrowStore();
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
    // Our own sellers pay out to our own account, so they carry no cap a flood could exhaust.
    policy: { ...RELEASE_POLICY, uncappedSellers: mirroredSellers() },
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
  const recover = recoveries(deps, mirror);
  const audit = auditRunner(
    {
      store,
      chain: new MirrorAudit(escrow, mirror),
      statusReader: mirror,
      balance: mirror,
      clock: SystemClock,
      // The faucet and the builders' own top-ups keep the fee float, they are not payments.
      float: new Set(["0.0.2", ...builders]),
    },
    sql ? new PostgresAuditStore(sql) : new MemoryAuditStore(),
    healersOf(recover),
    AUDIT_WINDOW_MS,
  );
  // Read-only checks of each part; the status page shows them and nothing here moves money.
  const probes = [
    new MirrorProbe(mirror, SystemClock),
    escrowAccountProbe(mirror),
    storeProbe(store, sql !== null),
    new EnsProbe(directory, sellers.good),
    judgeProbe(Boolean(process.env.GROQ_API_KEY), store, SystemClock),
    tachiProbe(process.env.TACHI_RPC_URL, process.env.TACHI_RECEIPTS_ADDRESS),
    driftProbe({ lastAudit: audit.latest }, SystemClock),
    refundsProbe(store, SystemClock),
  ];
  return {
    deps,
    probes,
    mirror,
    builders,
    escrow,
    topic: topic ?? null,
    runDemo,
    receipts: receipts(),
    reputationMirror: ensMirror,
    recover,
    audit,
  };
};

let built: ReturnType<typeof build> | null = null;

// One Hedera client, viem client and store per warm function, never one per request.
export const app = () => {
  built ??= build();
  return built;
};

const HEALTH_TTL_MS = 30_000;
const PROBE_TIMEOUT_MS = 3_000;
const healthCache = new TtlCache<"health", HealthReport>({ ttlMs: HEALTH_TTL_MS, max: 1 });

// Probes are read-only, so a burst of status visits shares one run for 30 s.
export const healthReport = (): Promise<HealthReport> =>
  healthCache.remember("health", () =>
    checkHealth(app().probes, { timeoutMs: PROBE_TIMEOUT_MS, now: SystemClock.now() }),
  );

// For after(): keeps a serverless function alive until queued ENS reputation mirror writes finish.
export const reputationSettled = (): Promise<void> =>
  built?.reputationMirror?.settled() ?? Promise.resolve();

// Pages call this before reading, so refunds Hedera ran by itself show up without a cron job, and
// a seller whose payout failed after the refund schedule was deleted still gets paid, and check
// log entries HCS refused earlier are written, and final outcomes get their Signet receipt.
// The cron route's check; CRON_SECRET stays on the server and an unset one lets nobody in.
export const cronAuthorized = (header: string | null): boolean =>
  bearerMatches(process.env.CRON_SECRET, header);

const auditThrottled = throttledSteps(() => [["audit", () => app().audit.run()]], AUDIT_EVERY_MS);

export const reconcileNow = throttledSteps(() => {
  const { deps, receipts, recover } = app();
  const steps: Step[] = [
    // First, so an open that stopped half way gets its refund clock before anything else.
    ["opens", recover.opens],
    // Opens that expired without a clock, which recoverOpened leaves alone, are refunded directly.
    ["expired opens", recover.expiredOpens],
    ["refunds", recover.refunds],
    ["payouts", recover.payouts],
    ["agent cancels", recover.agentCancels],
    ["check logs", () => retryCheckLogs({ store: deps.store, checkLog: deps.checkLog }, 5)],
    ["reputation", () => retryReputations(deps, 20)],
  ];
  // After the steps above, so escrows they just made final get their receipt in the same run.
  if (receipts) {
    const receiptLedger = receipts.ledger;
    steps.push(["receipts", () => recordReceipts({ store: deps.store, receiptLedger })]);
  }
  // Last, so it compares what the steps above left behind.
  steps.push(["audit", auditThrottled]);
  return steps;
}, 10_000);

// A reconcile run can finish escrows, so the mirror writes it queues are waited on after it.
export const reconcileThenSettle = async (): Promise<void> => {
  await reconcileNow();
  await reputationSettled();
};
