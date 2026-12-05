import { describe, expect, test } from "bun:test";
import {
  type Escrow,
  type EscrowState,
  MemoryEscrowStore,
  newEscrow,
  type PaymentGateway,
  PaymentRejected,
  type PromiseParse,
  parsePromise,
  RELEASE_POLICY,
  type ReleasePolicy,
  type SellerPromise,
  type SettledPayment,
} from "@epitropos/escrow";
import { EnsResolver } from "@epitropos/escrow/infrastructure";
import { parseAccountId, parsePaymentId, tinybar } from "@epitropos/shared-kernel";
import {
  FakeBalance,
  FakeCheckLog,
  FakePayouts,
  FakePromiseDirectory,
  FakeRefundClock,
  FakeSeller,
  FixedClock,
} from "@epitropos/testing";
import { type PaidCallDeps, paidCall, verdictHeader } from "../src/server/paid-call.ts";

const NAME = "rates.epitropos.eth";
const now = new Date("2026-12-05T09:00:00Z");
const RESOURCE = `https://epitropos.example/api/call/${NAME}`;

const promiseJson = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    v: 1,
    payTo: "0.0.7001",
    asset: "0.0.0",
    price: "500000000",
    fields: ["hbarUsd", "asOf"],
    freshField: "asOf",
    maxAgeSec: 60,
    maxLatencyMs: 2000,
    refundAfterSec: 180,
    ...over,
  });

const parsed = (json: string): PromiseParse =>
  parsePromise(NAME, { context: null, endpoint: "https://rates.example/rate", promise: json });

class FakeGateway implements PaymentGateway {
  required = 0;
  settled = 0;
  reject: string | null = null;
  async paymentRequired(p: SellerPromise) {
    this.required++;
    const headers = new Headers({ "PAYMENT-REQUIRED": `price ${p.price.minor}` });
    return {
      status: 402 as const,
      headers,
      body: { accepts: [{ amount: p.price.minor.toString() }] },
    };
  }
  async settle(p: SellerPromise): Promise<SettledPayment> {
    this.settled++;
    if (this.reject) throw new PaymentRejected(this.reject);
    return {
      paymentId: parsePaymentId("0.0.9185802@1796218621.641600380"),
      payer: parseAccountId("0.0.9001"),
      amount: p.price,
      txId: "0.0.9185802@1796218621.641600380",
    };
  }
}

// A refund clock whose start takes `ms`, to tell a parallel route from a sequential one.
class SlowClock extends FakeRefundClock {
  constructor(private readonly ms: number) {
    super();
  }
  override async start(i: Parameters<FakeRefundClock["start"]>[0]) {
    await new Promise((r) => setTimeout(r, this.ms));
    return super.start(i);
  }
}

const setup = (o: { json?: string; delayMs?: number; policy?: ReleasePolicy } = {}) => {
  const gateway = new FakeGateway();
  const directory = new FakePromiseDirectory(new Map([[NAME, parsed(o.json ?? promiseJson())]]));
  const seller = new FakeSeller(
    {
      status: 200,
      latencyMs: 300,
      timedOut: false,
      body: { hbarUsd: "0.050909", asOf: new Date(now.getTime() - 5000).toISOString() },
    },
    o.delayMs ?? 0,
  );
  const deps: PaidCallDeps = {
    store: new MemoryEscrowStore(),
    refundClock: new SlowClock(o.delayMs ?? 0),
    payouts: new FakePayouts(),
    balance: new FakeBalance(tinybar(100_000_000_000n)),
    checkLog: new FakeCheckLog(),
    clock: new FixedClock(now),
    directory,
    gateway,
    seller,
    retryBaseMs: 0,
    policy: o.policy ?? RELEASE_POLICY,
  };
  return { deps, gateway, seller, directory };
};

describe("paidCall", () => {
  test("no payment header answers 402 with the gateway's requirements", async () => {
    const { deps, gateway } = setup();
    const res = await paidCall(deps, NAME, null, RESOURCE);
    expect(res.status).toBe(402);
    expect(res.headers.get("PAYMENT-REQUIRED")).toBe("price 500000000");
    expect(gateway.required).toBe(1);
  });

  test("a bad promise answers 424 and never asks for payment", async () => {
    const { deps, gateway } = setup({ json: "{" });
    const res = await paidCall(deps, NAME, null, RESOURCE);
    expect(res.status).toBe(424);
    expect(((await res.json()) as { error: string }).error).toBe("promise_invalid");
    expect(gateway.required + gateway.settled).toBe(0);
  });

  test("a promise ENS cannot confirm right now is refused, even if an older read is cached", async () => {
    const clock = new FixedClock(now);
    let down = false;
    const records: Record<string, string> = {
      "agent-endpoint[web]": "https://rates.example/rate",
      "eth.epitropos.promise": promiseJson(),
    };
    const read = async (_name: string, key: string) => {
      if (down) throw new Error("rpc down");
      return records[key] ?? null;
    };
    const { deps, gateway } = setup();
    const live = { ...deps, directory: new EnsResolver(read, clock) };
    expect((await paidCall(live, NAME, null, RESOURCE)).status).toBe(402);
    clock.advance(61_000);
    down = true;
    const res = await paidCall(live, NAME, "signed", RESOURCE);
    expect(res.status).toBe(424);
    expect(gateway.settled).toBe(0);
  });

  test("a valid payment returns the seller body with verdict and escrow headers", async () => {
    const { deps } = setup();
    const res = await paidCall(deps, NAME, "signed", RESOURCE);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Epitropos-Verdict")).toBe("pass");
    expect(res.headers.get("X-Epitropos-Escrow")).toBe("0.0.9185802@1796218621.641600380");
    expect(((await res.json()) as { hbarUsd: string }).hbarUsd).toBe("0.050909");
  });

  test("a rejected payment answers 402 with the reason", async () => {
    const { deps, gateway } = setup();
    gateway.reject = "invalid_signature";
    const res = await paidCall(deps, NAME, "signed", RESOURCE);
    expect(res.status).toBe(402);
    expect(((await res.json()) as { reason: string }).reason).toBe("invalid_signature");
  });

  test("the seller is called with the promise timeout plus 500 ms", async () => {
    const { deps, seller } = setup();
    await paidCall(deps, NAME, "signed", RESOURCE);
    expect(seller.calls[0]?.timeoutMs).toBe(2500);
  });

  test("the refund clock and the seller call run together, not one after the other", async () => {
    const { deps } = setup({ delayMs: 100 });
    const t = performance.now();
    await paidCall(deps, NAME, "signed", RESOURCE);
    expect(performance.now() - t).toBeLessThan(250);
  });
});

describe("verdictHeader", () => {
  const at = (state: EscrowState, kind: "pass" | "fail" | null = "pass"): Escrow => ({
    ...newEscrow(
      {
        paymentId: parsePaymentId("0.0.9185802@1796218621.641600380"),
        payer: parseAccountId("0.0.9001"),
        amount: tinybar(500_000_000n),
      },
      NAME,
      now,
    ),
    state,
    verdict: kind === null ? null : kind === "pass" ? { kind } : { kind, reasons: ["stale"] },
  });

  test.each([
    ["agent_cancelling", "cancelled_by_agent"],
    ["cancelled_by_agent", "cancelled_by_agent"],
    ["awaiting_approval", "held"],
    ["refunded_late", "refunded"],
    ["refunded_direct", "refunded"],
    ["paid_out", "pass"],
    ["cancelling", "pass"],
  ] as const)("a passed check in %s reports %s", (state, header) => {
    expect(verdictHeader(at(state))).toBe(header);
  });

  test("a failed check reports fail, and an unjudged escrow its state", () => {
    expect(verdictHeader(at("failed", "fail"))).toBe("fail");
    expect(verdictHeader(at("opened", null))).toBe("opened");
  });
});

describe("the seller's daily cap", () => {
  test("a seller at its cap is refused with 429 before any quote or payment", async () => {
    const { deps, gateway } = setup({
      policy: { ...RELEASE_POLICY, sellerCap: tinybar(400_000_000n) },
    });
    const quote = await paidCall(deps, NAME, null, RESOURCE);
    expect(quote.status).toBe(429);
    expect(await quote.json()).toMatchObject({ error: "seller_daily_limit" });
    const paid = await paidCall(deps, NAME, "signed", RESOURCE);
    expect(paid.status).toBe(429);
    expect(gateway.required).toBe(0);
    expect(gateway.settled).toBe(0);
  });

  test("the cap is read under the promise's normalised name, the key payouts reserve under", async () => {
    const typed = "Rates.Epitropos.ETH";
    const { deps } = setup();
    const directory = new FakePromiseDirectory(
      new Map([
        [
          typed,
          parsePromise(typed, {
            context: null,
            endpoint: "https://rates.example/rate",
            promise: promiseJson(),
          }),
        ],
      ]),
    );
    const store = new MemoryEscrowStore();
    const asked: string[] = [];
    store.sellerReserved = async (seller) => {
      asked.push(seller);
      return 0n;
    };
    await paidCall({ ...deps, directory, store }, typed, null, RESOURCE);
    expect(asked).toEqual([NAME]);
  });

  test("one of our own sellers is never capped", async () => {
    const { deps } = setup({
      policy: {
        ...RELEASE_POLICY,
        sellerCap: tinybar(400_000_000n),
        uncappedSellers: new Set([NAME]),
      },
    });
    expect((await paidCall(deps, NAME, null, RESOURCE)).status).toBe(402);
  });
});
