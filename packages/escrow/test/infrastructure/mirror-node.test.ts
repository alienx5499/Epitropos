import { describe, expect, test } from "bun:test";
import { Transient } from "@epitropos/shared-kernel";
import { must } from "@epitropos/testing";
import { MirrorNode } from "../../src/infrastructure/hedera/mirror-node.ts";

const ESCROW = "0.0.11640687";

// Shapes recorded from testnet.mirrornode.hedera.com on 2 Dec 2026, trimmed to the fields read.
const schedule = (n: number, executed: string | null, deleted = false) => ({
  schedule_id: `0.0.${n}`,
  deleted,
  executed_timestamp: executed,
  expiration_time: "1796218736.307000000",
  memo: "epitropos:refund:x",
  wait_for_expiry: true,
});

type Handler = (url: URL) => unknown;
const fakeFetch = (handler: Handler, delayMs = 0) => {
  const urls: URL[] = [];
  let active = 0;
  let peak = 0;
  const fn = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    urls.push(url);
    active++;
    peak = Math.max(peak, active);
    try {
      if (delayMs) {
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, delayMs);
          init?.signal?.addEventListener("abort", () => {
            clearTimeout(t);
            reject(new DOMException("timed out", "TimeoutError"));
          });
        });
      }
      const body = handler(url);
      return body === undefined ? new Response("{}", { status: 404 }) : Response.json(body);
    } finally {
      active--;
    }
  };
  return { fn: fn as typeof fetch, urls, peak: () => peak };
};

describe("MirrorNode.statuses", () => {
  test("120 schedule ids take at most 2 page requests, filtered to the escrow account", async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `0.0.${1000 + i}`);
    const f = fakeFetch((url) => {
      const page2 = url.searchParams.get("page") === "2";
      const from = page2 ? 1100 : 1000;
      const count = page2 ? 20 : 100;
      return {
        schedules: Array.from({ length: count }, (_, i) => schedule(from + i, null)),
        links: { next: page2 ? null : `/api/v1/schedules?page=2&account.id=${ESCROW}` },
      };
    });
    const out = await new MirrorNode(ESCROW, f.fn).statuses(ids);
    expect(f.urls).toHaveLength(2);
    expect(f.urls[0]?.searchParams.get("account.id")).toBe(ESCROW);
    expect(f.urls[0]?.searchParams.getAll("schedule.id")).toEqual(["gte:0.0.1000", "lte:0.0.1119"]);
    expect(out.size).toBe(120);
  });

  test("maps executed and deleted schedules and skips ids it was not asked for", async () => {
    const f = fakeFetch(() => ({
      schedules: [
        schedule(11701318, "1796218736.012106881"),
        schedule(11701319, null, true),
        schedule(11701320, null),
      ],
      links: { next: null },
    }));
    const out = await new MirrorNode(ESCROW, f.fn).statuses(["0.0.11701318", "0.0.11701319"]);
    expect(out.size).toBe(2);
    expect(must(out.get("0.0.11701318"))).toEqual({
      executedAt: new Date(1796218736012),
      deleted: false,
      txId: "1796218736.012106881",
    });
    expect(must(out.get("0.0.11701319")).deleted).toBe(true);
  });

  test("no ids means no request", async () => {
    const f = fakeFetch(() => ({}));
    expect((await new MirrorNode(ESCROW, f.fn).statuses([])).size).toBe(0);
    expect(f.urls).toHaveLength(0);
  });

  test("a mirror slower than the timeout aborts with Transient", async () => {
    const f = fakeFetch(() => ({ schedules: [], links: { next: null } }), 200);
    const run = new MirrorNode(ESCROW, f.fn, { timeoutMs: 20 }).statuses(["0.0.1"]);
    await expect(run).rejects.toThrow(Transient);
  });
});

describe("MirrorNode.fees", () => {
  test("charged_tx_fee comes back in tinybars for sdk ids and scheduled timestamps", async () => {
    const f = fakeFetch((url) => {
      if (url.pathname.endsWith("/transactions/0.0.11640687-1796218580-977391713")) {
        return {
          transactions: [{ charged_tx_fee: 19584417, scheduled: false, result: "SUCCESS" }],
        };
      }
      if (url.searchParams.get("timestamp") === "1796218736.012106881") {
        return { transactions: [{ charged_tx_fee: 195843, scheduled: true, result: "SUCCESS" }] };
      }
      return undefined;
    });
    const out = await new MirrorNode(ESCROW, f.fn).fees([
      "0.0.11640687@1796218580.977391713",
      "1796218736.012106881",
      "0.0.11640687@1796218999.000000001",
    ]);
    expect(must(out.get("0.0.11640687@1796218580.977391713")).minor).toBe(19_584_417n);
    expect(must(out.get("1796218736.012106881")).minor).toBe(195_843n);
    expect(out.has("0.0.11640687@1796218999.000000001")).toBe(false);
  });

  test("runs at most 5 lookups at once", async () => {
    const f = fakeFetch(() => ({ transactions: [{ charged_tx_fee: 1, scheduled: false }] }), 10);
    const ids = Array.from({ length: 12 }, (_, i) => `0.0.1@1.${i}`);
    expect((await new MirrorNode(ESCROW, f.fn).fees(ids)).size).toBe(12);
    expect(f.peak()).toBeLessThanOrEqual(5);
  });
});

describe("MirrorNode.exchangeRate", () => {
  test("returns the current rate as whole cents per whole hbars", async () => {
    const f = fakeFetch(() => ({
      current_rate: {
        cent_equivalent: 152728,
        hbar_equivalent: 30000,
        expiration_time: 1796223600,
      },
    }));
    expect(await new MirrorNode(ESCROW, f.fn).exchangeRate()).toEqual({
      cents: 152728n,
      hbars: 30000n,
      // Rates last an hour, so this one took effect an hour before it expires.
      validFrom: new Date((1796223600 - 3600) * 1000),
    });
  });
});

describe("MirrorNode.sentWithMemo", () => {
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  const tx = (id: string, memo: string, result = "SUCCESS") => ({
    transaction_id: id,
    memo_base64: b64(memo),
    result,
    name: "CRYPTOTRANSFER",
  });

  test("finds the successful escrow transfer with the memo, in SDK id form", async () => {
    const f = fakeFetch((url) =>
      url.searchParams.get("page") === "2"
        ? { transactions: [tx("0.0.11640687-1796210900-000000005", "epitropos:payout:a")] }
        : {
            transactions: [tx("0.0.11640687-1796210800-000000001", "epitropos:refund:a")],
            links: { next: `/api/v1/transactions?page=2&account.id=${ESCROW}` },
          },
    );
    const since = new Date("2026-12-05T09:00:00.250Z");
    const id = await new MirrorNode(ESCROW, f.fn).sentWithMemo("epitropos:payout:a", since);
    expect(id).toBe("0.0.11640687@1796210900.000000005");
    const q = must(f.urls[0]).searchParams;
    expect(q.get("account.id")).toBe(ESCROW);
    expect(q.get("transactiontype")).toBe("CRYPTOTRANSFER");
    expect(q.get("result")).toBe("success");
    expect(q.get("timestamp")).toBe(`gte:${Math.floor(since.getTime() / 1000)}`);
  });

  test("a failed transfer with the memo does not count, and none found is null", async () => {
    const f = fakeFetch(() => ({
      transactions: [tx("0.0.11640687-1796210900-000000005", "epitropos:payout:a", "INVALID")],
    }));
    expect(await new MirrorNode(ESCROW, f.fn).sentWithMemo("epitropos:payout:a", new Date(0))).toBe(
      null,
    );
  });

  test("running out of pages before the end is an unknown answer, never a no", async () => {
    const f = fakeFetch(() => ({
      transactions: [],
      links: { next: `/api/v1/transactions?account.id=${ESCROW}&more=1` },
    }));
    await expect(
      new MirrorNode(ESCROW, f.fn).sentWithMemo("epitropos:payout:a", new Date(0)),
    ).rejects.toThrow(Transient);
    expect(f.urls).toHaveLength(5);
  });
});
