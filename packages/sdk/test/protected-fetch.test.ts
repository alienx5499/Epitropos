import { describe, expect, test } from "bun:test";
import type { ClientHederaSigner } from "@x402/hedera";
import {
  CallFailedError,
  createProtectedFetch,
  EndpointNotFoundError,
  quote,
  type TextReader,
} from "../src/index.ts";

const ESCROW_ID = "0.0.9185802@1796218621.641600380";
const BASE = "https://epitropos.example/api/call/";
// The fake fetch never answers 402, so the signer is never asked to sign.
const signer = {} as ClientHederaSigner;

const reply = (verdict: string | null, status = 200, body = "{}") => {
  const headers = new Headers({ "X-Epitropos-Escrow": ESCROW_ID });
  if (verdict) headers.set("X-Epitropos-Verdict", verdict);
  return new Response(body, { status, headers });
};

const setup = (res: Response, record: string | null = BASE) => {
  const urls: string[] = [];
  const reads: string[] = [];
  const fakeFetch = (async (u: string | URL | Request) => {
    urls.push(u instanceof Request ? u.url : String(u));
    return res;
  }) as typeof fetch;
  const readText: TextReader = async (name, key) => {
    reads.push(`${name} ${key}`);
    return record;
  };
  return { urls, reads, fakeFetch, readText };
};

describe("createProtectedFetch", () => {
  test("pass: resolves the endpoint from ENS and returns the answer with a HashScan link", async () => {
    const { urls, reads, fakeFetch, readText } = setup(reply("pass", 200, '{"hbarUsd":"0.05"}'));
    const pf = createProtectedFetch({
      signer,
      network: "hedera:testnet",
      fetch: fakeFetch,
      readText,
    });
    const r = await pf("weather.epitropos.eth");
    expect(reads).toEqual(["epitropos.eth agent-endpoint[web]"]);
    expect(urls).toEqual([`${BASE}weather.epitropos.eth`]);
    expect(r).toEqual({
      verdict: "pass",
      escrowId: ESCROW_ID,
      paymentTx: "https://hashscan.io/testnet/transaction/0.0.9185802-1796218621-641600380",
      answer: '{"hbarUsd":"0.05"}',
      refundNote: null,
    });
  });

  test("fail: carries the refund note", async () => {
    const { fakeFetch, readText } = setup(reply("fail"));
    const pf = createProtectedFetch({
      signer,
      network: "hedera:testnet",
      fetch: fakeFetch,
      readText,
    });
    const r = await pf("stale.epitropos.eth");
    expect(r.verdict).toBe("fail");
    expect(r.refundNote).toContain("refund");
  });

  test("cancelled_by_agent is a known verdict with a refund note", async () => {
    const { fakeFetch, readText } = setup(reply("cancelled_by_agent"));
    const pf = createProtectedFetch({
      signer,
      network: "hedera:testnet",
      fetch: fakeFetch,
      readText,
    });
    const r = await pf("weather.epitropos.eth");
    expect(r.verdict).toBe("cancelled_by_agent");
    // The judge refunds at once; only a fail waits for the schedule's expiry.
    expect(r.refundNote).toContain("refunds it now");
    expect(r.refundNote).not.toContain("at expiry");
  });

  test.each([["held"], ["refunded"]] as const)(
    "%s is a known verdict with a refund note",
    async (h) => {
      const { fakeFetch, readText } = setup(reply(h));
      const pf = createProtectedFetch({
        signer,
        network: "hedera:testnet",
        fetch: fakeFetch,
        readText,
      });
      const r = await pf("weather.epitropos.eth");
      expect(r.verdict).toBe(h);
      expect(r.refundNote).toContain("refund");
    },
  );

  test.each([["opened"], [null]])(
    "unknown: header %p maps to unknown with no refund note",
    async (h) => {
      const { fakeFetch, readText } = setup(reply(h));
      const pf = createProtectedFetch({
        signer,
        network: "hedera:testnet",
        fetch: fakeFetch,
        readText,
      });
      const r = await pf("weather.epitropos.eth");
      expect(r.verdict).toBe("unknown");
      expect(r.refundNote).toBeNull();
    },
  );

  test("an explicit endpoint skips ENS", async () => {
    const { urls, reads, fakeFetch, readText } = setup(reply("pass"), null);
    const pf = createProtectedFetch({
      signer,
      network: "hedera:testnet",
      endpoint: "http://localhost:3000/api/call/",
      fetch: fakeFetch,
      readText,
    });
    await pf("weather.epitropos.eth");
    expect(reads).toEqual([]);
    expect(urls[0]).toBe("http://localhost:3000/api/call/weather.epitropos.eth");
  });

  test("a missing ENS endpoint record throws EndpointNotFoundError", async () => {
    const { fakeFetch, readText } = setup(reply("pass"), null);
    const pf = createProtectedFetch({
      signer,
      network: "hedera:testnet",
      fetch: fakeFetch,
      readText,
    });
    expect(pf("weather.epitropos.eth")).rejects.toBeInstanceOf(EndpointNotFoundError);
  });

  test("an HTTP error throws CallFailedError with the status and body", async () => {
    const { fakeFetch, readText } = setup(reply(null, 424, '{"error":"promise_invalid"}'));
    const pf = createProtectedFetch({
      signer,
      network: "hedera:testnet",
      fetch: fakeFetch,
      readText,
    });
    const err = await pf("weather.epitropos.eth").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CallFailedError);
    expect((err as CallFailedError).status).toBe(424);
    expect((err as CallFailedError).body).toContain("promise_invalid");
  });

  test("with no endpoint, rpc url or reader it fails loudly instead of reading env", () => {
    expect(() => createProtectedFetch({ signer, network: "hedera:testnet" })).toThrow(
      "reads no env",
    );
  });
});

describe("quote", () => {
  const terms = JSON.stringify({
    accepts: [{ amount: "1500000000", asset: "0.0.0", payTo: "0.0.11645779" }],
  });

  test("reads price and payee from the 402 terms without paying", async () => {
    const { urls, fakeFetch, readText } = setup(new Response(terms, { status: 402 }));
    const q = await quote("weather.epitropos.eth", { fetch: fakeFetch, readText });
    expect(urls).toEqual([`${BASE}weather.epitropos.eth`]);
    expect(q).toMatchObject({ price: "1500000000", asset: "0.0.0", payTo: "0.0.11645779" });
  });

  test("a broken promise surfaces as CallFailedError", async () => {
    const { fakeFetch, readText } = setup(new Response("{}", { status: 424 }));
    expect(quote("x.epitropos.eth", { fetch: fakeFetch, readText })).rejects.toBeInstanceOf(
      CallFailedError,
    );
  });
});
