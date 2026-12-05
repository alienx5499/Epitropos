import type { ChainDebit, ChainSchedule, ChainVerdict } from "../../application/rebuild-plan.ts";
import type { FailReason } from "../../domain/check.ts";
import { fromStamp, type MirrorNode, sdkTxId } from "./mirror-node.ts";

const PAGE = 100;
const PAGES = 10;

type Window = { from: Date; until: Date };
type Read<T> = { items: T[]; truncated: boolean };
type Leg = { account: string; amount: number };
type MirrorSchedule = {
  schedule_id: string;
  memo: string;
  consensus_timestamp: string;
  executed_timestamp: string | null;
  deleted: boolean;
  expiration_time: string | null;
  creator_account_id: string;
};
type MirrorDebit = {
  transaction_id: string;
  memo_base64: string;
  result: string;
  transfers?: Leg[];
  token_transfers?: Leg[];
};
type MirrorMessage = {
  consensus_timestamp: string;
  message: string;
  chunk_info?: { initial_transaction_id?: { account_id: string; transaction_valid_start: string } };
};

const range = (q: URLSearchParams, w: Window) => {
  q.append("timestamp", `gte:${Math.floor(w.from.getTime() / 1000)}`);
  q.append("timestamp", `lte:${Math.ceil(w.until.getTime() / 1000)}`);
  return q;
};
const text = (b64: string) => Buffer.from(b64, "base64").toString("utf8");
const REASONS: readonly string[] = [
  "status_not_ok",
  "bad_json",
  "missing_field",
  "too_slow",
  "stale",
];

// A check log message as HederaHcs writes it; anything else on the topic is ignored.
export const verdictOf = (m: MirrorMessage): ChainVerdict | null => {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(text(m.message));
  } catch {
    return null;
  }
  const ok =
    typeof v.paymentId === "string" &&
    typeof v.seller === "string" &&
    (v.verdict === "pass" || v.verdict === "fail") &&
    Array.isArray(v.reasons) &&
    v.reasons.every((r) => REASONS.includes(r)) &&
    typeof v.latencyMs === "number" &&
    (v.ageSec === null || typeof v.ageSec === "number") &&
    typeof v.at === "string" &&
    !Number.isNaN(Date.parse(v.at));
  if (!ok) return null;
  const first = m.chunk_info?.initial_transaction_id;
  return {
    paymentId: v.paymentId as string,
    seller: v.seller as string,
    verdict: v.verdict as "pass" | "fail",
    reasons: v.reasons as FailReason[],
    latencyMs: v.latencyMs as number,
    ageSec: v.ageSec as number | null,
    at: new Date(v.at as string),
    logTx: first ? `${first.account_id}@${first.transaction_valid_start}` : m.consensus_timestamp,
  };
};

// Reads the escrow's own history for the rebuild script, every listing capped at PAGES pages.
export class MirrorHistory {
  constructor(
    private readonly escrowAccount: string,
    private readonly mirror: MirrorNode,
  ) {}

  private async pages<T>(first: string, key: string, stop?: (t: T) => boolean): Promise<Read<T>> {
    const items: T[] = [];
    let path: string | null = first;
    for (let page = 0; path && page < PAGES; page++) {
      const body: Record<string, unknown> | null = await this.mirror.get(path);
      const got = (body?.[key] ?? []) as T[];
      const kept = stop ? got.filter((t) => !stop(t)) : got;
      items.push(...kept);
      path =
        kept.length < got.length ? null : ((body?.links as { next: string | null })?.next ?? null);
    }
    return { items, truncated: path !== null };
  }

  // Schedules have no time filter, so they are read newest first until one is older than `from`.
  async schedules(from: Date): Promise<Read<ChainSchedule>> {
    const q = new URLSearchParams({
      "account.id": this.escrowAccount,
      order: "desc",
      limit: String(PAGE),
    });
    const r = await this.pages<MirrorSchedule>(
      `/api/v1/schedules?${q}`,
      "schedules",
      (s) => fromStamp(s.consensus_timestamp) < from,
    );
    const items = r.items
      .filter((s) => s.creator_account_id === this.escrowAccount)
      .map((s) => ({
        scheduleId: s.schedule_id,
        memo: s.memo,
        createdStamp: s.consensus_timestamp,
        executedStamp: s.executed_timestamp,
        deleted: s.deleted,
        expiresAt: s.expiration_time ? fromStamp(s.expiration_time) : null,
      }));
    return { items, truncated: r.truncated };
  }

  // Transfers the escrow paid for and sent, so nobody else can plant a memo here.
  async debits(w: Window): Promise<Read<ChainDebit>> {
    const q = range(
      new URLSearchParams({
        "account.id": this.escrowAccount,
        type: "debit",
        transactiontype: "CRYPTOTRANSFER",
        result: "success",
        order: "asc",
        limit: String(PAGE),
      }),
      w,
    );
    const r = await this.pages<MirrorDebit>(`/api/v1/transactions?${q}`, "transactions");
    const items = r.items
      .filter(
        (t) => t.result === "SUCCESS" && t.transaction_id.startsWith(`${this.escrowAccount}-`),
      )
      .map((t) => {
        const tokens = t.token_transfers ?? [];
        const legs = tokens.length > 0 ? tokens : (t.transfers ?? []);
        return {
          txId: sdkTxId(t.transaction_id),
          memo: text(t.memo_base64),
          credits: legs
            .filter((l) => l.amount > 0 && l.account !== this.escrowAccount)
            .map((l) => ({ account: l.account, amount: BigInt(l.amount) })),
        };
      });
    return { items, truncated: r.truncated };
  }

  async verdicts(topic: string, w: Window): Promise<Read<ChainVerdict> & { unreadable: number }> {
    const q = range(new URLSearchParams({ order: "asc", limit: String(PAGE) }), w);
    const r = await this.pages<MirrorMessage>(`/api/v1/topics/${topic}/messages?${q}`, "messages");
    const parsed = r.items.map(verdictOf);
    const items = parsed.filter((v): v is ChainVerdict => v !== null);
    return { items, truncated: r.truncated, unreadable: parsed.length - items.length };
  }
}
