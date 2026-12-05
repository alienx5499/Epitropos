import { afterEach, describe, expect, test } from "bun:test";
import { type DriftReport, MemoryEscrowStore } from "@epitropos/escrow";
import { MemoryAuditStore } from "@epitropos/escrow/infrastructure";
import { tinybar } from "@epitropos/shared-kernel";
import { FakeBalance, FakeStatusReader, FixedClock } from "@epitropos/testing";
import { GET } from "../src/app/api/cron/audit/route.ts";
import { auditRunner } from "../src/server/audit.ts";
import { bearerMatches } from "../src/server/cron-auth.ts";
import { statusLine, statusViewModel, timeAgo } from "../src/server/status-view.ts";

const now = new Date("2026-12-07T12:00:00Z");
const report = (p: Partial<DriftReport> = {}): DriftReport => ({
  at: "2026-12-07T11:55:00.000Z",
  from: "2026-12-06T11:00:00.000Z",
  until: "2026-12-07T11:55:00.000Z",
  differences: [],
  balance: { mirror: "1500000000", held: "500000000" },
  healed: [],
  notes: [],
  ...p,
});

describe("bearerMatches", () => {
  test("only the exact bearer token passes, and no secret lets nobody in", () => {
    expect(bearerMatches("s3cret", "Bearer s3cret")).toBe(true);
    expect(bearerMatches("s3cret", "Bearer s3cre")).toBe(false);
    expect(bearerMatches("s3cret", "s3cret")).toBe(false);
    expect(bearerMatches("s3cret", null)).toBe(false);
    expect(bearerMatches(undefined, "Bearer ")).toBe(false);
    expect(bearerMatches("", "Bearer ")).toBe(false);
  });
});

describe("GET /api/cron/audit", () => {
  const before = process.env.CRON_SECRET;
  afterEach(() => {
    if (before === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = before;
  });

  test("answers 401 without the secret, before building anything", async () => {
    process.env.CRON_SECRET = "s3cret";
    const wrong = new Request("https://x.test/api/cron/audit", {
      headers: { authorization: "Bearer nope" },
    });
    expect((await GET(wrong)).status).toBe(401);
    expect((await GET(new Request("https://x.test/api/cron/audit"))).status).toBe(401);
  });
});

describe("auditRunner", () => {
  test("keeps the report in memory and in the store, and a fresh instance reads the store", async () => {
    const store = new MemoryAuditStore();
    const deps = {
      store: new MemoryEscrowStore(),
      chain: {
        incoming: async () => ({ transfers: [], truncated: false }),
        results: async () => new Map<string, string | null>(),
      },
      statusReader: new FakeStatusReader(),
      balance: new FakeBalance(tinybar(7n)),
      clock: new FixedClock(now),
      float: new Set<string>(),
    };
    const first = auditRunner(deps, store, {}, 3_600_000);
    const r = await first.run();
    expect(r.from).toBe("2026-12-07T11:00:00.000Z");
    expect(await first.latest()).toEqual(r);
    expect(await auditRunner(deps, store, {}, 3_600_000).latest()).toEqual(r);
  });
});

describe("status view", () => {
  test("time ago reads in plain words", () => {
    expect(timeAgo(new Date(now.getTime() - 20_000), now)).toBe("just now");
    expect(timeAgo(new Date(now.getTime() - 5 * 60_000), now)).toBe("5 min ago");
    expect(timeAgo(new Date(now.getTime() - 3 * 3_600_000), now)).toBe("3 h ago");
    expect(timeAgo(new Date(now.getTime() - 86_400_000), now)).toBe("1 day ago");
  });

  test("the shared line counts differences and says when nothing was checked", () => {
    expect(statusLine(null, now)).toBe("Not checked against Hedera yet");
    expect(statusLine(report(), now)).toBe("Checked against Hedera 5 min ago · 0 differences");
  });

  test("each difference links to HashScan, the schedule when there is one", () => {
    const vm = statusViewModel(
      report({
        differences: [
          {
            kind: "schedule_mismatch",
            paymentId: "0.0.1@1.1",
            txId: null,
            scheduleId: "0.0.5001",
            detail: "paid_out, schedule still pending",
            fix: null,
          },
          {
            kind: "unmatched_payment",
            paymentId: null,
            txId: "0.0.77@1796210731.9",
            scheduleId: null,
            detail: "no row has this payment id",
            fix: null,
          },
        ],
        healed: [{ step: "refunds", fixed: 2 }],
      }),
      now,
    );
    expect(vm.stamp).toBe("Differences");
    expect(vm.rows.map((r) => r.href)).toEqual([
      "https://hashscan.io/testnet/schedule/0.0.5001",
      "https://hashscan.io/testnet/transaction/0.0.77-1796210731-9",
    ]);
    expect(vm.healed).toEqual([{ key: "refunds", text: "Refunds booked: 2" }]);
    expect(vm.balance).toContain("15.0000 HBAR in escrow; open escrows hold 5.0000 HBAR");
  });
});
