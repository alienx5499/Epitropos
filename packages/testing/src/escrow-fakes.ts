import type {
  CheckLog,
  CheckLogEntry,
  EscrowBalance,
  PayoutHistory,
  PayoutQuery,
  Payouts,
  PromiseDirectory,
  PromiseParse,
  ReceiptLedger,
  RefundClock,
  ScheduleHistory,
  ScheduleStatusReader,
  SellerGateway,
  SellerResponse,
  TxFeeReader,
  VerdictReceipt,
} from "@epitropos/escrow";
import type { AccountId, Money, PaymentId } from "@epitropos/shared-kernel";

// Lets a test make the next few calls of a fake throw.
class Failures {
  private pending: Error[] = [];

  queue(error: Error, times: number): void {
    for (let i = 0; i < times; i++) this.pending.push(error);
  }

  check(): void {
    const next = this.pending.shift();
    if (next) throw next;
  }
}

type StartInput = Parameters<RefundClock["start"]>[0];

export class FakeRefundClock implements RefundClock {
  readonly starts: StartInput[] = [];
  readonly cancels: string[] = [];
  alreadyExecuted = false;
  private readonly byPayment = new Map<PaymentId, { scheduleId: string; txId: string }>();
  private readonly failures = new Failures();

  // `order` is shared with other fakes so a test can assert which call came first.
  constructor(private readonly order: string[] = []) {}

  get created(): number {
    return this.byPayment.size;
  }

  failNext(error: Error, times = 1): void {
    this.failures.queue(error, times);
  }

  async start(i: StartInput): Promise<{ scheduleId: string; txId: string }> {
    this.starts.push(i);
    this.order.push("start");
    this.failures.check();
    const known = this.byPayment.get(i.paymentId);
    if (known) return known;
    const made = {
      scheduleId: `0.0.${1000 + this.byPayment.size}`,
      txId: `0.0.1@1.${this.byPayment.size}`,
    };
    this.byPayment.set(i.paymentId, made);
    return made;
  }

  async cancel(
    scheduleId: string,
  ): Promise<{ result: "cancelled"; txId: string } | { result: "already_executed" }> {
    this.cancels.push(scheduleId);
    this.order.push("cancel");
    return this.alreadyExecuted
      ? { result: "already_executed" }
      : { result: "cancelled", txId: `0.0.1@2.${this.cancels.length}` };
  }
}

export class FakePayouts implements Payouts {
  readonly paid: { to: AccountId; amount: Money; memo: string }[] = [];
  private readonly failures = new Failures();

  constructor(private readonly order: string[] = []) {}

  failNext(error: Error, times = 1): void {
    this.failures.queue(error, times);
  }

  async pay(i: { to: AccountId; amount: Money; memo: string }): Promise<{ txId: string }> {
    this.order.push("pay");
    this.failures.check();
    this.paid.push(i);
    return { txId: `0.0.1@3.${this.paid.length}` };
  }
}

export class FakeCheckLog implements CheckLog {
  readonly entries: CheckLogEntry[] = [];
  private readonly failures = new Failures();

  failNext(error: Error, times = 1): void {
    this.failures.queue(error, times);
  }

  async append(e: CheckLogEntry): Promise<{ sequence: number; txId: string }> {
    this.failures.check();
    this.entries.push(e);
    return { sequence: this.entries.length, txId: `0.0.1@4.${this.entries.length}` };
  }
}

export class FakeSeller implements SellerGateway {
  readonly calls: { endpoint: URL; timeoutMs: number }[] = [];

  constructor(
    public response: SellerResponse,
    private readonly delayMs = 0,
  ) {}

  async call(endpoint: URL, timeoutMs: number): Promise<SellerResponse> {
    this.calls.push({ endpoint, timeoutMs });
    if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
    return this.response;
  }
}

export class FakePromiseDirectory implements PromiseDirectory {
  readonly lookups: (readonly string[])[] = [];

  constructor(private readonly known: Map<string, PromiseParse>) {}

  async lookup(names: readonly string[]): Promise<Map<string, PromiseParse>> {
    this.lookups.push(names);
    return new Map(
      names.map((n) => [
        n,
        this.known.get(n) ?? { ok: false, reason: "missing_record", detail: "no such name" },
      ]),
    );
  }
}

export class FakeBalance implements EscrowBalance {
  constructor(public balance: Money) {}

  async hbar(): Promise<Money> {
    return this.balance;
  }
}

type ScheduleStatus = { executedAt: Date | null; deleted: boolean; txId: string | null };

export class FakeStatusReader implements ScheduleStatusReader {
  readonly calls: (readonly string[])[] = [];
  private readonly known = new Map<string, ScheduleStatus>();

  set(scheduleId: string, s: ScheduleStatus): void {
    this.known.set(scheduleId, s);
  }

  async statuses(ids: readonly string[]): Promise<Map<string, ScheduleStatus>> {
    this.calls.push(ids);
    const out = new Map<string, ScheduleStatus>();
    for (const id of ids) {
      const s = this.known.get(id);
      if (s) out.set(id, s);
    }
    return out;
  }
}

export class FakeFeeReader implements TxFeeReader {
  readonly calls: (readonly string[])[] = [];
  private readonly known = new Map<string, Money>();

  set(txId: string, fee: Money): void {
    this.known.set(txId, fee);
  }

  async fees(txIds: readonly string[]): Promise<Map<string, Money>> {
    this.calls.push(txIds);
    const out = new Map<string, Money>();
    for (const id of txIds) {
      const fee = this.known.get(id);
      if (fee) out.set(id, fee);
    }
    return out;
  }
}

export class FakePayoutHistory implements PayoutHistory {
  readonly calls: PayoutQuery[] = [];
  private readonly known = new Map<string, string>();

  set(memo: string, txId: string): void {
    this.known.set(memo, txId);
  }

  async sentWithMemo(q: PayoutQuery): Promise<string | null> {
    this.calls.push(q);
    return this.known.get(q.memo) ?? null;
  }
}

export class FakeScheduleHistory implements ScheduleHistory {
  readonly calls: { memo: string; from: Date; until: Date }[] = [];
  private readonly known = new Map<string, string>();

  set(memo: string, scheduleId: string): void {
    this.known.set(memo, scheduleId);
  }

  async createdWithMemo(q: { memo: string; from: Date; until: Date }): Promise<string | null> {
    this.calls.push(q);
    return this.known.get(q.memo) ?? null;
  }
}

export class FakeReceiptLedger implements ReceiptLedger {
  readonly batches: (readonly VerdictReceipt[])[] = [];
  private readonly onChain = new Set<PaymentId>();
  private readonly failures = new Failures();
  private written = 0;

  failNext(error: Error, times = 1): void {
    this.failures.queue(error, times);
  }

  // The chain already holds this id, as after a crash between the write and the store save.
  alreadyOnChain(id: PaymentId): void {
    this.onChain.add(id);
  }

  async record(rs: readonly VerdictReceipt[]): Promise<Map<PaymentId, string | null>> {
    this.failures.check();
    this.batches.push(rs);
    const out = new Map<PaymentId, string | null>();
    for (const r of rs) {
      out.set(r.paymentId, this.onChain.has(r.paymentId) ? null : `0xreceipt${++this.written}`);
      this.onChain.add(r.paymentId);
    }
    return out;
  }
}
