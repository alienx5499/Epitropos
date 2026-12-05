import { describe, expect, test } from "bun:test";
import { type AccountId, Transient, tinybar } from "@epitropos/shared-kernel";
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

  test("ids the capped range scan did not reach are read one by one", async () => {
    // One old stuck schedule plus a new one, with 1,000 other escrow schedules between them.
    const f = fakeFetch((url) => {
      const one = url.pathname.match(/\/schedules\/0\.0\.(\d+)$/);
      if (one) return schedule(Number(one[1]), one[1] === "5000" ? "1796218736.000000001" : null);
      const after = Number(url.searchParams.get("after") ?? 3000);
      return {
        schedules: Array.from({ length: 100 }, (_, i) => schedule(after + 1 + i, null)),
        links: { next: `/api/v1/schedules?account.id=${ESCROW}&after=${after + 100}` },
      };
    });
    const out = await new MirrorNode(ESCROW, f.fn).statuses(["0.0.3001", "0.0.5000"]);
    expect(out.size).toBe(2);
    expect(must(out.get("0.0.5000")).executedAt).toEqual(new Date(1796218736000));
    expect(f.urls.filter((u) => u.pathname.endsWith("/schedules/0.0.5000"))).toHaveLength(1);
    expect(f.urls.some((u) => u.pathname.endsWith("/schedules/0.0.3001"))).toBe(false);
  });

  test("an id the mirror does not know stays out of the answer", async () => {
    const f = fakeFetch((url) =>
      url.pathname.endsWith("/schedules") ? { schedules: [], links: { next: null } } : undefined,
    );
    expect((await new MirrorNode(ESCROW, f.fn).statuses(["0.0.1"])).size).toBe(0);
    expect(f.urls).toHaveLength(2);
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

  test("one failed lookup skips that id and keeps the fees that did come back", async () => {
    const f = fakeFetch((url) => {
      if (url.pathname.endsWith("-1-3")) throw new Error("socket hang up");
      return { transactions: [{ charged_tx_fee: 7, scheduled: false }] };
    });
    const ids = Array.from({ length: 6 }, (_, i) => `0.0.1@1.${i}`);
    const out = await new MirrorNode(ESCROW, f.fn).fees(ids);
    expect(out.size).toBe(5);
    expect(out.has("0.0.1@1.3")).toBe(false);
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
  const PAYEE = "0.0.7001" as AccountId;
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  const tx = (id: string, memo: string, credit: [string, number], result = "SUCCESS") => ({
    transaction_id: id,
    memo_base64: b64(memo),
    result,
    transfers: [
      { account: ESCROW, amount: -credit[1] - 1000 },
      { account: credit[0], amount: credit[1] },
      { account: "0.0.802", amount: 1000 },
    ],
  });
  const q = {
    memo: "epitropos:payout:a",
    to: PAYEE,
    amount: tinybar(475_000_000n),
    from: new Date("2026-12-05T09:00:00.250Z"),
    until: new Date("2026-12-05T09:06:00.500Z"),
  };

  test("finds the escrow's own payout to the payee, asking only for escrow debits in the window", async () => {
    const f = fakeFetch((url) =>
      url.searchParams.get("page") === "2"
        ? { transactions: [tx(`${ESCROW}-1796210900-000000005`, q.memo, [PAYEE, 475_000_000])] }
        : {
            transactions: [
              tx(`${ESCROW}-1796210800-000000001`, "epitropos:refund:a", ["0.0.9001", 5]),
            ],
            links: { next: `/api/v1/transactions?page=2&account.id=${ESCROW}` },
          },
    );
    expect(await new MirrorNode(ESCROW, f.fn).sentWithMemo(q)).toBe(
      `${ESCROW}@1796210900.000000005`,
    );
    const p = must(f.urls[0]).searchParams;
    expect(p.get("account.id")).toBe(ESCROW);
    expect(p.get("type")).toBe("debit");
    expect(p.get("result")).toBe("success");
    expect(p.getAll("timestamp")).toEqual([
      `gte:${Math.floor(q.from.getTime() / 1000)}`,
      `lte:${Math.ceil(q.until.getTime() / 1000)}`,
    ]);
  });

  test("a transfer someone else paid for, with the right memo, is not a payout", async () => {
    const f = fakeFetch(() => ({
      transactions: [tx("0.0.6666-1796210900-000000005", q.memo, [PAYEE, 475_000_000])],
    }));
    expect(await new MirrorNode(ESCROW, f.fn).sentWithMemo(q)).toBe(null);
  });

  test("the wrong payee, the wrong amount or a failed result is not a payout", async () => {
    const f = fakeFetch(() => ({
      transactions: [
        tx(`${ESCROW}-1796210900-000000001`, q.memo, ["0.0.6666", 475_000_000]),
        tx(`${ESCROW}-1796210900-000000002`, q.memo, [PAYEE, 1]),
        tx(`${ESCROW}-1796210900-000000003`, q.memo, [PAYEE, 475_000_000], "INVALID"),
      ],
    }));
    expect(await new MirrorNode(ESCROW, f.fn).sentWithMemo(q)).toBe(null);
  });

  test("running out of pages before the end is an unknown answer, never a no", async () => {
    const f = fakeFetch(() => ({
      transactions: [],
      links: { next: `/api/v1/transactions?account.id=${ESCROW}&more=1` },
    }));
    await expect(new MirrorNode(ESCROW, f.fn).sentWithMemo(q)).rejects.toThrow(Transient);
    expect(f.urls).toHaveLength(5);
  });
});

describe("MirrorNode.createdWithMemo", () => {
  const memo = "epitropos:refund:x";
  const from = new Date("2026-12-05T09:00:00Z");
  const q = { memo, from, until: new Date(from.getTime() + 360_000) };
  const create = (n: number, payer = ESCROW) => ({
    transaction_id: `${payer}-1796210800-00000000${n}`,
    entity_id: `0.0.${n}`,
  });
  const sched = (n: number, m: string) => ({
    ...schedule(n, null),
    memo: m,
    creator_account_id: ESCROW,
  });
  const isSchedule = (url: URL) => url.pathname.startsWith("/api/v1/schedules/");

  test("finds the escrow's schedule with the memo among its creates in the window", async () => {
    const f = fakeFetch((url) => {
      if (url.pathname === "/api/v1/schedules/0.0.1") return sched(1, "epitropos:refund:y");
      if (url.pathname === "/api/v1/schedules/0.0.2") return sched(2, memo);
      return { transactions: [create(1), create(2)] };
    });
    expect(await new MirrorNode(ESCROW, f.fn).createdWithMemo(q)).toBe("0.0.2");
    const p = must(f.urls[0]).searchParams;
    expect(p.get("transactiontype")).toBe("SCHEDULECREATE");
    expect(p.get("account.id")).toBe(ESCROW);
  });

  test("reads schedules a few at a time and stops at the batch holding the match", async () => {
    const f = fakeFetch((url) => {
      const n = Number(url.pathname.split(".").pop());
      if (isSchedule(url)) return sched(n, n === 2 ? memo : "epitropos:refund:y");
      return { transactions: [1, 2, 3, 4, 5, 6, 7].map((i) => create(i)) };
    });
    expect(await new MirrorNode(ESCROW, f.fn).createdWithMemo(q)).toBe("0.0.2");
    // One page read, then the first batch of five; creates 6 and 7 are never read.
    expect(f.urls).toHaveLength(6);
  });

  test("a create someone else paid for is never read", async () => {
    const f = fakeFetch((url) =>
      isSchedule(url) ? sched(3, memo) : { transactions: [create(3, "0.0.6666")] },
    );
    expect(await new MirrorNode(ESCROW, f.fn).createdWithMemo(q)).toBe(null);
    expect(f.urls).toHaveLength(1);
  });

  test("a schedule the mirror cannot show, or pages left unread, is unknown", async () => {
    const missing = fakeFetch((url) =>
      isSchedule(url) ? undefined : { transactions: [create(4)] },
    );
    await expect(new MirrorNode(ESCROW, missing.fn).createdWithMemo(q)).rejects.toThrow(Transient);
    const endless = fakeFetch(() => ({
      transactions: [],
      links: { next: "/api/v1/transactions?n=1" },
    }));
    await expect(new MirrorNode(ESCROW, endless.fn).createdWithMemo(q)).rejects.toThrow(Transient);
  });
});

describe("MirrorNode.funders", () => {
  // A fake mirror: each account's creation time, and the transaction at each timestamp.
  type Creation = { account: string; payer: string; at: string };
  const mirror = (creations: Creation[], records = creations) =>
    fakeFetch((url) => {
      const account = url.pathname.match(/\/accounts\/(.+)$/)?.[1];
      if (account) {
        const c = records.find((r) => r.account === account);
        return c ? { account, created_timestamp: c.at } : undefined;
      }
      const at = url.searchParams.get("timestamp");
      const c = creations.find((r) => r.at === at);
      return {
        transactions: c
          ? [{ transaction_id: `${c.payer}-${c.at.replace(".", "-")}`, entity_id: c.account }]
          : [],
      };
    });

  test("a heavy creator's own funder is found, however many accounts it created", async () => {
    const own = { account: "0.0.50", payer: "0.0.7", at: "1796200000.000000001" };
    const children = Array.from({ length: 30 }, (_, i) => ({
      account: `0.0.${3000 + i}`,
      payer: "0.0.50",
      at: `17962100${String(i).padStart(2, "0")}.000000001`,
    }));
    const f = mirror([own, ...children]);
    const out = await new MirrorNode(ESCROW, f.fn).funders(["0.0.50", "0.0.3029"]);
    expect(out.get("0.0.50")).toBe("0.0.7");
    expect(out.get("0.0.3029")).toBe("0.0.50");
    expect(f.urls.every((u) => !u.searchParams.has("account.id"))).toBe(true);
  });

  test("a normal account reads its creator's payer, and the answer is cached", async () => {
    const f = mirror([{ account: "0.0.2001", payer: "0.0.50", at: "1796210730.000000001" }]);
    const node = new MirrorNode(ESCROW, f.fn);
    expect([...(await node.funders(["0.0.2001"]))]).toEqual([["0.0.2001", "0.0.50"]]);
    await node.funders(["0.0.2001"]);
    expect(f.urls).toHaveLength(2);
    expect(f.urls[0]?.searchParams.get("transactions")).toBe("false");
  });

  test("a missing creation leaves the account out, so it counts as unverified", async () => {
    const record = { account: "0.0.2002", payer: "0.0.50", at: "1796210730.000000001" };
    const noTx = mirror([], [record]);
    expect((await new MirrorNode(ESCROW, noTx.fn).funders(["0.0.2002"])).size).toBe(0);
    const noAccount = mirror([]);
    expect((await new MirrorNode(ESCROW, noAccount.fn).funders(["0.0.2002"])).size).toBe(0);
    const other = mirror([{ ...record, account: "0.0.9999" }], [record]);
    expect((await new MirrorNode(ESCROW, other.fn).funders(["0.0.2002"])).size).toBe(0);
  });
});

describe("MirrorNode caches", () => {
  test("the exchange rate is read once inside a minute", async () => {
    const f = fakeFetch(() => ({
      current_rate: {
        cent_equivalent: 152728,
        hbar_equivalent: 30000,
        expiration_time: 1796216400,
      },
    }));
    const node = new MirrorNode(ESCROW, f.fn);
    await node.exchangeRate();
    await node.exchangeRate();
    expect(f.urls).toHaveLength(1);
  });

  test("a fee is read once, and a transaction the mirror lacks is asked for again", async () => {
    let known = false;
    const f = fakeFetch((url) =>
      url.pathname.includes("-1-1") || known
        ? { transactions: [{ charged_tx_fee: 7, scheduled: false }] }
        : undefined,
    );
    const node = new MirrorNode(ESCROW, f.fn);
    await node.fees(["0.0.1@1.1"]);
    await node.fees(["0.0.1@1.1"]);
    expect(f.urls).toHaveLength(1);
    await node.fees(["0.0.1@2.2"]);
    await node.fees(["0.0.1@2.2"]);
    expect(f.urls).toHaveLength(3);
    known = true;
    expect((await node.fees(["0.0.1@2.2"])).get("0.0.1@2.2")).toEqual(tinybar(7n));
  });
});
