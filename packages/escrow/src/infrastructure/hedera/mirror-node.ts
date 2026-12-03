import { type Money, Transient, tinybar } from "@epitropos/shared-kernel";
import type { ScheduleStatusReader, TxFeeReader } from "../../application/ports.ts";

const TESTNET = "https://testnet.mirrornode.hedera.com";
const PAGE = 100;
const FEE_CONCURRENCY = 5;

type Status = { executedAt: Date | null; deleted: boolean; txId: string | null };
type MirrorSchedule = { schedule_id: string; deleted: boolean; executed_timestamp: string | null };
type MirrorTx = { charged_tx_fee: number; scheduled: boolean };

const entityNum = (id: string) => Number(id.split(".")[2]);

// Mirror timestamps are "seconds.nanos"; millisecond precision is enough for display and order.
const fromStamp = (s: string) => new Date(Math.floor(Number(s) * 1000));

// "0.0.1@123.456" is the SDK form; the mirror wants "0.0.1-123-456".
const mirrorTxPath = (id: string) => {
  if (!id.includes("@")) return `/api/v1/transactions?timestamp=${id}`;
  const [account, time] = id.split("@");
  return `/api/v1/transactions/${account}-${time?.replace(".", "-")}`;
};

export class MirrorNode implements ScheduleStatusReader, TxFeeReader {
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

  private async get<T>(path: string): Promise<T | null> {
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
        if (!wanted.has(s.schedule_id)) continue;
        const at = s.executed_timestamp;
        out.set(s.schedule_id, {
          executedAt: at ? fromStamp(at) : null,
          deleted: s.deleted,
          txId: at,
        });
      }
      path = body?.links?.next ?? null;
    }
    return out;
  }

  // The mirror has no multi-id transaction filter, so lookups run in parallel with a cap.
  async fees(txIds: readonly string[]): Promise<Map<string, Money>> {
    const out = new Map<string, Money>();
    const queue = [...txIds];
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        const body = await this.get<{ transactions?: MirrorTx[] }>(mirrorTxPath(id));
        const tx = body?.transactions?.[0];
        if (tx) out.set(id, tinybar(BigInt(tx.charged_tx_fee)));
      }
    };
    await Promise.all(Array.from({ length: Math.min(FEE_CONCURRENCY, queue.length) }, worker));
    return out;
  }

  // Kept as a ratio of whole numbers so USD display never goes through a float.
  async exchangeRate(): Promise<{ cents: bigint; hbars: bigint; validFrom: Date }> {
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
