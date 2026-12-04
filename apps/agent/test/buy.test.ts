import { describe, expect, test } from "bun:test";
import { createProtectedFetch } from "@epitropos/sdk";
import type { ClientHederaSigner } from "@x402/hedera";
import { buy } from "../src/buy.ts";

const ESCROW_ID = "0.0.9185802@1796218621.641600380";

const setup = (res: Response, record: string | null = "https://epitropos.example/api/call/") => {
  const lines: string[] = [];
  const urls: string[] = [];
  const protectedFetch = createProtectedFetch({
    // The fake fetch never answers 402, so the signer is never asked to sign.
    signer: {} as ClientHederaSigner,
    network: "hedera:testnet",
    fetch: (async (u: string | URL | Request) => {
      urls.push(u instanceof Request ? u.url : String(u));
      return res;
    }) as typeof fetch,
    readText: async () => record,
  });
  const deps = { protectedFetch, print: (l: string) => lines.push(l) };
  return { deps, lines, urls, record };
};

describe("buy", () => {
  test("a paid call that passes prints PASS, the escrow id and a HashScan link", async () => {
    const res = Response.json(
      { hbarUsd: "0.050909" },
      { headers: { "X-Epitropos-Verdict": "pass", "X-Epitropos-Escrow": ESCROW_ID } },
    );
    const { deps, lines, urls } = setup(res);
    expect(await buy(deps, "weather.epitropos.eth")).toBe(0);
    expect(urls).toEqual(["https://epitropos.example/api/call/weather.epitropos.eth"]);
    const out = lines.join("\n");
    expect(out).toContain("PASS");
    expect(out).toContain(ESCROW_ID);
    expect(out).toContain(
      "https://hashscan.io/testnet/transaction/0.0.9185802-1796218621-641600380",
    );
  });

  test("a failed check prints FAIL and that the refund will fire by itself", async () => {
    const res = Response.json(
      {},
      { headers: { "X-Epitropos-Verdict": "fail", "X-Epitropos-Escrow": ESCROW_ID } },
    );
    const { deps, lines } = setup(res);
    expect(await buy(deps, "stale.epitropos.eth")).toBe(0);
    expect(lines.join("\n")).toContain("FAIL");
    expect(lines.join("\n")).toContain("refund");
  });

  test("a broken promise prints the error and exits 1", async () => {
    const res = Response.json(
      { error: "promise_invalid", reason: "bad_json", detail: "x" },
      { status: 424 },
    );
    const { deps, lines } = setup(res);
    expect(await buy(deps, "weather.epitropos.eth")).toBe(1);
    expect(lines.join("\n")).toContain("promise_invalid");
  });

  test("an escrow with no endpoint record exits 1", async () => {
    const { deps, lines } = setup(new Response(), null);
    expect(await buy(deps, "weather.epitropos.eth")).toBe(1);
    expect(lines[0]).toContain("pass --via <url>");
  });
});
