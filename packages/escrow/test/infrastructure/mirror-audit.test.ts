import { describe, expect, test } from "bun:test";
import { creditsOf, MirrorAudit } from "../../src/infrastructure/hedera/mirror-audit.ts";
import { MirrorNode } from "../../src/infrastructure/hedera/mirror-node.ts";

const ESCROW = "0.0.11640687";

// Shapes as testnet.mirrornode.hedera.com returns them, trimmed to the fields read.
const credit = (n: number, legs: { account: string; amount: number }[]) => ({
  transaction_id: `0.0.4242-1796210730-00000000${n}`,
  consensus_timestamp: `1796210731.00000000${n}`,
  result: "SUCCESS",
  transfers: legs,
});
const payment = (n: number) =>
  credit(n, [
    { account: "0.0.9001", amount: -500 },
    { account: ESCROW, amount: 500 },
    { account: "0.0.4242", amount: -10 },
    { account: "0.0.3", amount: 10 },
  ]);

const fakeFetch = (handler: (url: URL) => unknown) => {
  const urls: URL[] = [];
  const fn = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    urls.push(url);
    const body = handler(url);
    return body === undefined ? new Response("{}", { status: 404 }) : Response.json(body);
  };
  return { fn: fn as typeof fetch, urls };
};
const audit = (f: { fn: typeof fetch }) => new MirrorAudit(ESCROW, new MirrorNode(ESCROW, f.fn));

describe("creditsOf", () => {
  test("a payment credits the escrow its net amount and lists every debited account", () => {
    expect(creditsOf(payment(1), ESCROW)).toEqual([
      {
        txId: "0.0.4242@1796210730.000000001",
        senders: ["0.0.9001", "0.0.4242"],
        amount: { minor: 500n, asset: "HBAR" },
        at: new Date(1796210731000),
      },
    ]);
  });

  test("the escrow's own transfers and net debits are not credits", () => {
    const own = { ...payment(2), transaction_id: `${ESCROW}-1796210730-000000002` };
    const payout = credit(3, [
      { account: ESCROW, amount: -400 },
      { account: ESCROW, amount: 7 },
      { account: "0.0.800", amount: -7 },
      { account: "0.0.7001", amount: 400 },
    ]);
    expect(creditsOf(own, ESCROW)).toEqual([]);
    expect(creditsOf(payout, ESCROW)).toEqual([]);
  });

  test("a token payment is a credit in that token", () => {
    const t = {
      ...credit(4, []),
      token_transfers: [
        { token_id: "0.0.429274", account: "0.0.9001", amount: -100 },
        { token_id: "0.0.429274", account: ESCROW, amount: 100 },
      ],
    };
    expect(creditsOf(t, ESCROW)[0]?.amount).toEqual({
      minor: 100n,
      asset: { hts: "0.0.429274", decimals: 6 },
    });
  });
});

describe("MirrorAudit.incoming", () => {
  test("asks for credits in the window and stops after a bounded number of pages", async () => {
    const f = fakeFetch(() => ({
      transactions: [payment(1)],
      links: { next: `/api/v1/transactions?account.id=${ESCROW}&next=1` },
    }));
    const out = await audit(f).incoming({
      from: new Date(1796210000000),
      until: new Date(1796219000000),
    });
    expect(f.urls).toHaveLength(10);
    expect(out.truncated).toBe(true);
    const q = f.urls[0]?.searchParams;
    expect(q?.get("type")).toBe("credit");
    expect(q?.getAll("timestamp")).toEqual(["gte:1796210000", "lte:1796219000"]);
  });
});

describe("MirrorAudit.results", () => {
  test("reads the create's result, null for an unknown id, and leaves out a failed lookup", async () => {
    const f = fakeFetch((url) => {
      if (url.pathname.endsWith("0.0.1-1-1")) {
        return {
          transactions: [
            { result: "SUCCESS", scheduled: true },
            { result: "INVALID_SIGNATURE", scheduled: false },
          ],
        };
      }
      if (url.pathname.endsWith("0.0.1-1-3")) throw new Error("socket closed");
      return undefined;
    });
    const out = await audit(f).results(["0.0.1@1.1", "0.0.1@1.2", "0.0.1@1.3"]);
    expect(out.get("0.0.1@1.1")).toBe("INVALID_SIGNATURE");
    expect(out.get("0.0.1@1.2")).toBe(null);
    expect(out.has("0.0.1@1.3")).toBe(false);
  });
});
