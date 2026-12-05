import { describe, expect, test } from "bun:test";
import { MirrorHistory, verdictOf } from "../../src/infrastructure/hedera/mirror-history.ts";
import { MirrorNode } from "../../src/infrastructure/hedera/mirror-node.ts";

const ESCROW = "0.0.11640687";
const b64 = (s: string) => Buffer.from(s).toString("base64");
const entry = {
  v: 1,
  paymentId: "0.0.123@1796210730.1",
  seller: "weather.epitropos.eth",
  verdict: "fail",
  reasons: ["stale"],
  latencyMs: 300,
  ageSec: 700,
  price: "500000000",
  fee: "0",
  scheduleId: "0.0.5001",
  at: "2026-12-05T09:00:10.000Z",
};

const fakeFetch = (handler: (url: URL) => unknown) => {
  const urls: URL[] = [];
  const fn = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    urls.push(url);
    return Response.json(handler(url));
  };
  return { fn: fn as typeof fetch, urls };
};
const history = (f: { fn: typeof fetch }) =>
  new MirrorHistory(ESCROW, new MirrorNode(ESCROW, f.fn));

describe("verdictOf", () => {
  test("a check log message becomes a verdict with the tx id that wrote it", () => {
    const v = verdictOf({
      consensus_timestamp: "1796210741.000000001",
      message: b64(JSON.stringify(entry)),
      chunk_info: {
        initial_transaction_id: { account_id: ESCROW, transaction_valid_start: "1796210740.5" },
      },
    });
    expect(v).toMatchObject({ paymentId: entry.paymentId, verdict: "fail", reasons: ["stale"] });
    expect(v?.logTx).toBe(`${ESCROW}@1796210740.5`);
  });

  test("anything else on the topic is ignored", () => {
    const msg = (m: string) => ({ consensus_timestamp: "1.2", message: b64(m) });
    expect(verdictOf(msg("not json"))).toBe(null);
    expect(verdictOf(msg(JSON.stringify({ ...entry, verdict: "maybe" })))).toBe(null);
    expect(verdictOf(msg(JSON.stringify({ ...entry, reasons: ["made_up"] })))).toBe(null);
  });
});

describe("MirrorHistory.schedules", () => {
  test("reads newest first and stops at the first schedule older than the window", async () => {
    const s = (n: number, stamp: string, creator = ESCROW) => ({
      schedule_id: `0.0.${n}`,
      memo: `epitropos:refund:x${n}`,
      consensus_timestamp: stamp,
      executed_timestamp: null,
      deleted: false,
      expiration_time: "1796210900.0",
      creator_account_id: creator,
    });
    const f = fakeFetch(() => ({
      schedules: [s(3, "1796210800.0"), s(2, "1796210700.0", "0.0.42"), s(1, "1796200000.0")],
      links: { next: "/api/v1/schedules?page=2" },
    }));
    const out = await history(f).schedules(new Date(1796210000000));
    expect(f.urls).toHaveLength(1);
    expect(out.items.map((x) => x.scheduleId)).toEqual(["0.0.3"]);
    expect(out.truncated).toBe(false);
  });
});

describe("MirrorHistory.debits", () => {
  test("keeps the escrow's own transfers with their memo and the accounts credited", async () => {
    const f = fakeFetch(() => ({
      transactions: [
        {
          transaction_id: `${ESCROW}-1796210790-000000001`,
          memo_base64: b64("epitropos:payout:0.0.123@1796210730.1"),
          result: "SUCCESS",
          transfers: [
            { account: ESCROW, amount: -475_009_000 },
            { account: "0.0.7001", amount: 475_000_000 },
            { account: "0.0.3", amount: 9000 },
          ],
        },
        {
          transaction_id: "0.0.42-1796210791-000000002",
          memo_base64: b64("epitropos:payout:0.0.123@1796210730.1"),
          result: "SUCCESS",
          transfers: [{ account: ESCROW, amount: -1 }],
        },
      ],
      links: { next: null },
    }));
    const out = await history(f).debits({ from: new Date(0), until: new Date(1796219000000) });
    expect(out.items).toEqual([
      {
        txId: `${ESCROW}@1796210790.000000001`,
        memo: "epitropos:payout:0.0.123@1796210730.1",
        credits: [
          { account: "0.0.7001", amount: 475_000_000n },
          { account: "0.0.3", amount: 9000n },
        ],
      },
    ]);
    expect(f.urls[0]?.searchParams.get("type")).toBe("debit");
  });
});
