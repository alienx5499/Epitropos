import { type Money, safeErrorText, Transient, tinybar } from "@epitropos/shared-kernel";
import type {
  AccountFunders,
  EscrowBalance,
  PayoutHistory,
  PayoutQuery,
  ScheduleHistory,
  ScheduleStatusReader,
  TxFeeReader,
} from "../../application/ports.ts";
import { TtlCache } from "../cache/ttl-cache.ts";
import { accountCreatedPath, type CreateTx, funderFrom } from "./mirror-funders.ts";

const TESTNET = "https://testnet.mirrornode.hedera.com";
const PAGE = 100;
const FEE_CONCURRENCY = 5;
// An account's creator never changes; "not found" may only be mirror lag, so it expires.
const FUNDER_MISS_MS = 5 * 60_000;
// Hedera sets a new rate hourly; a minute of lag in the dollar figure is harmless.
const RATE_TTL_MS = 60_000;
const FEE_CACHE_MAX = 10_000;

type Rate = { cents: bigint; hbars: bigint; validFrom: Date };

type Status = { executedAt: Date | null; deleted: boolean; txId: string | null };
type MirrorSchedule = {
  schedule_id: string;
  deleted: boolean;
  executed_timestamp: string | null;
  memo?: string;
  creator_account_id?: string;
};
type MirrorTx = { charged_tx_fee: number; scheduled: boolean };
type MirrorTransfer = {
  transaction_id: string;
  memo_base64: string;
  result: string;
  transfers?: { account: string; amount: number }[];
  token_transfers?: { token_id: string; account: string; amount: number }[];
};
// The escrow sends a handful of transactions per payment, so a few pages cover any recovery window.
const MEMO_PAGES = 5;

const entityNum = (id: string) => Number(id.split(".")[2]);

// Runs `fn` over `items`, at most FEE_CONCURRENCY at once. An item that fails is skipped, so one
// mirror hiccup does not throw away the rest; callers treat a missing answer as "not known yet".
export const eachCapped = async (
  items: readonly string[],
  fn: (item: string) => Promise<void>,
): Promise<void> => {
  const queue = [...items];
  const failed: string[] = [];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      try {
        await fn(item);
      } catch (e) {
        failed.push(safeErrorText(e));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FEE_CONCURRENCY, queue.length) }, worker));
  if (failed.length > 0) console.warn(`mirror: ${failed.length} lookups skipped: ${failed[0]}`);
};

// Mirror timestamps are "seconds.nanos"; millisecond precision is enough for display and order.
export const fromStamp = (s: string) => new Date(Math.floor(Number(s) * 1000));

const toStatus = (s: MirrorSchedule): Status => {
  const at = s.executed_timestamp;
  return { executedAt: at ? fromStamp(at) : null, deleted: s.deleted, txId: at };
};

// "0.0.1@123.456" is the SDK form; the mirror wants "0.0.1-123-456".
export const mirrorTxPath = (id: string) => {
  if (!id.includes("@")) return `/api/v1/transactions?timestamp=${id}`;
  const [account, time] = id.split("@");
  return `/api/v1/transactions/${account}-${time?.replace(".", "-")}`;
};

// "0.0.1-123-000000456" is the mirror form; the SDK prints "0.0.1@123.000000456".
export const sdkTxId = (id: string) => {
  const [account, secs, nanos] = id.split("-");
  return `${account}@${secs}.${nanos}`;
};

export class MirrorNode
  implements
    ScheduleStatusReader,
    ScheduleHistory,
    TxFeeReader,
    PayoutHistory,
    EscrowBalance,
    AccountFunders
{
  private readonly funderCache = new TtlCache<string, string | null>({ ttlMs: null, max: 10_000 });
  // A fee the mirror reports is the final charge, so it is kept; a missing one is never cached.
  private readonly feeCache = new TtlCache<string, Money>({ ttlMs: null, max: FEE_CACHE_MAX });
  private readonly rateCache = new TtlCache<"rate", Rate>({ ttlMs: RATE_TTL_MS, max: 1 });

  private readonly timeoutMs: number;
  private readonly base: string;

  constructor(
    private readonly escrowAccount: string,
    private readonly fetchFn: typeof fetch = fetch,
    o: { timeoutMs?: number; base?: string } = {},
  ) {
    this.timeoutMs = o.timeoutMs ?? 5000;
    this.base = o.base ?? TESTNET;
  }

  // Public so the audit adapter shares this client's base, timeout and error mapping.
  async get<T>(path: string): Promise<T | null> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.base}${path}`, {
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      throw new Transient(`mirror ${path}: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Transient(`mirror ${path}: HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  // Hedera nodes no longer answer balance queries, so the escrow's balance comes from the mirror.
  // It can lag a few seconds; the check it feeds keeps a reserve well above that.
  async hbar(): Promise<Money> {
    const a = await this.get<{ balance?: { balance?: number | string } }>(
      `/api/v1/accounts/${this.escrowAccount}`,
    );
    if (a?.balance?.balance === undefined) {
      throw new Transient(`mirror has no balance for ${this.escrowAccount}`);
    }
    return tinybar(BigInt(a.balance.balance));
  }

  // One range query over the escrow's own schedules, filtered in memory, instead of one per id.
  async statuses(ids: readonly string[]): Promise<Map<string, Status>> {
    const out = new Map<string, Status>();
    if (ids.length === 0) return out;
    const wanted = new Set(ids);
    const sorted = [...wanted].sort((a, b) => entityNum(a) - entityNum(b));
    const q = new URLSearchParams({
      "account.id": this.escrowAccount,
      limit: String(PAGE),
      order: "asc",
    });
    q.append("schedule.id", `gte:${sorted[0]}`);
    q.append("schedule.id", `lte:${sorted.at(-1)}`);
    let path: string | null = `/api/v1/schedules?${q}`;
    const maxPages = Math.ceil(wanted.size / PAGE) + 2;
    for (let page = 0; path && page < maxPages && out.size < wanted.size; page++) {
      const body: { schedules?: MirrorSchedule[]; links?: { next: string | null } } | null =
        await this.get(path);
      for (const s of body?.schedules ?? []) {
        if (wanted.has(s.schedule_id)) out.set(s.schedule_id, toStatus(s));
      }
      path = body?.links?.next ?? null;
    }
    // One old row widens the range past the page cap; the ids it left unread are fetched directly.
    const missing = [...wanted].filter((id) => !out.has(id));
    await eachCapped(missing, async (id) => {
      const s = await this.get<MirrorSchedule>(`/api/v1/schedules/${id}`);
      if (s) out.set(id, toStatus(s));
    });
    return out;
  }

  // The mirror has no multi-id transaction filter, so lookups run in parallel with a cap.
  async fees(txIds: readonly string[]): Promise<Map<string, Money>> {
    const out = new Map<string, Money>();
    await eachCapped(txIds, async (id) => {
      const known = this.feeCache.peek(id);
      if (known) {
        out.set(id, known);
        return;
      }
      const body = await this.get<{ transactions?: MirrorTx[] }>(mirrorTxPath(id));
      const tx = body?.transactions?.[0];
      if (!tx) return;
      const fee = tinybar(BigInt(tx.charged_tx_fee));
      this.feeCache.set(id, fee);
      out.set(id, fee);
    });
    return out;
  }

  async funders(accounts: readonly string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    await eachCapped(accounts, async (a) => {
      const funder = await this.funderCache.remember(
        a,
        async () => {
          const acct = await this.get<{ created_timestamp?: string | null }>(accountCreatedPath(a));
          if (!acct?.created_timestamp) return null;
          const body = await this.get<{ transactions?: CreateTx[] }>(
            mirrorTxPath(acct.created_timestamp),
          );
          return funderFrom(a, body?.transactions);
        },
        (f) => (f === null ? FUNDER_MISS_MS : null),
      );
      if (funder) out.set(a, funder);
    });
    return out;
  }

  // Asks only for transfers that debited the escrow, so nobody else can add rows to scan or plant
  // a fake payout by sending the escrow a transfer with the right memo.
  async sentWithMemo(q: PayoutQuery): Promise<string | null> {
    const want = Buffer.from(q.memo).toString("base64");
    const params = new URLSearchParams({
      "account.id": this.escrowAccount,
      type: "debit",
      transactiontype: "CRYPTOTRANSFER",
      result: "success",
      order: "asc",
      limit: String(PAGE),
    });
    params.append("timestamp", `gte:${Math.floor(q.from.getTime() / 1000)}`);
    params.append("timestamp", `lte:${Math.ceil(q.until.getTime() / 1000)}`);
    let path: string | null = `/api/v1/transactions?${params}`;
    for (let page = 0; path && page < MEMO_PAGES; page++) {
      const body: { transactions?: MirrorTransfer[]; links?: { next: string | null } } | null =
        await this.get(path);
      const hit = body?.transactions?.find((t) => t.memo_base64 === want && this.isPayout(t, q));
      if (hit) return sdkTxId(hit.transaction_id);
      path = body?.links?.next ?? null;
    }
    // Pages left unread could hold the payout; saying "not sent" here could pay the seller twice.
    if (path) throw new Transient(`payout lookup for ${q.memo} stopped after ${MEMO_PAGES} pages`);
    return null;
  }

  // Lists the escrow's own successful schedule creates in the window, then reads each schedule's
  // memo; a window holds a few creates, one per payment opened in it.
  async createdWithMemo(q: { memo: string; from: Date; until: Date }): Promise<string | null> {
    const params = new URLSearchParams({
      "account.id": this.escrowAccount,
      transactiontype: "SCHEDULECREATE",
      result: "success",
      order: "asc",
      limit: String(PAGE),
    });
    params.append("timestamp", `gte:${Math.floor(q.from.getTime() / 1000)}`);
    params.append("timestamp", `lte:${Math.ceil(q.until.getTime() / 1000)}`);
    let path: string | null = `/api/v1/transactions?${params}`;
    for (let page = 0; path && page < MEMO_PAGES; page++) {
      const body: {
        transactions?: { transaction_id: string; entity_id: string | null }[];
        links?: { next: string | null };
      } | null = await this.get(path);
      for (const t of body?.transactions ?? []) {
        if (!t.entity_id || !t.transaction_id.startsWith(`${this.escrowAccount}-`)) continue;
        const s = await this.get<MirrorSchedule>(`/api/v1/schedules/${t.entity_id}`);
        if (!s) throw new Transient(`mirror has no schedule ${t.entity_id} yet`);
        if (s.memo === q.memo && s.creator_account_id === this.escrowAccount) return s.schedule_id;
      }
      path = body?.links?.next ?? null;
    }
    // Pages left unread could hold the schedule; saying "none" here could refund the buyer twice.
    if (path)
      throw new Transient(`schedule lookup for ${q.memo} stopped after ${MEMO_PAGES} pages`);
    return null;
  }

  // Paid for by the escrow (only its key can do that) and crediting the payee the exact share.
  private isPayout(t: MirrorTransfer, q: PayoutQuery): boolean {
    if (t.result !== "SUCCESS" || !t.transaction_id.startsWith(`${this.escrowAccount}-`)) {
      return false;
    }
    const minor = Number(q.amount.minor);
    const asset = q.amount.asset;
    return asset === "HBAR"
      ? (t.transfers ?? []).some((x) => x.account === q.to && x.amount === minor)
      : (t.token_transfers ?? []).some(
          (x) => x.token_id === asset.hts && x.account === q.to && x.amount === minor,
        );
  }

  // Kept as a ratio of whole numbers so USD display never goes through a float.
  exchangeRate(): Promise<Rate> {
    return this.rateCache.remember("rate", () => this.fetchRate());
  }

  private async fetchRate(): Promise<Rate> {
    const body = await this.get<{
      current_rate: { cent_equivalent: number; hbar_equivalent: number; expiration_time: number };
    }>("/api/v1/network/exchangerate");
    if (!body) throw new Transient("mirror exchange rate missing");
    return {
      cents: BigInt(body.current_rate.cent_equivalent),
      hbars: BigInt(body.current_rate.hbar_equivalent),
      // Hedera sets a new rate every hour; the one in force began an hour before it expires.
      validFrom: new Date((body.current_rate.expiration_time - 3600) * 1000),
    };
  }
}
