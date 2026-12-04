import { describe, expect, test } from "bun:test";
import {
  errorKind,
  type PayDeps,
  payCall,
  pickTestnetAccount,
  readTestnetBalance,
} from "../src/lib/visitor-pay.ts";

const ESCROW_ID = "0.0.9185802@1796218621.641600380";
const ORDER = {
  seller: "weather.epitropos.eth",
  accountId: "0.0.5005",
  priceTinybars: "1500000000",
};

const setup = (res: Response | Error, balance: bigint | null = 10_000_000_000n) => {
  const caps: string[] = [];
  const urls: string[] = [];
  const deps: PayDeps = {
    balanceOf: async () => balance,
    payingFetch: (max) => {
      caps.push(max);
      return async (url) => {
        urls.push(url);
        if (res instanceof Error) throw res;
        return res;
      };
    },
  };
  return { deps, caps, urls };
};

const paid = () =>
  new Response("{}", { status: 200, headers: { "X-Epitropos-Escrow": ESCROW_ID } });

describe("payCall", () => {
  test("pays the seller's route with the promise's price as the cap and returns the escrow", async () => {
    const { deps, caps, urls } = setup(paid());
    expect(await payCall(deps, ORDER)).toEqual({ ok: true, escrowId: ESCROW_ID });
    expect(caps).toEqual(["1500000000"]);
    expect(urls).toEqual(["/api/call/weather.epitropos.eth"]);
  });

  test("asks for nothing without a whole positive HBAR price", async () => {
    for (const priceTinybars of [null, "0", "1.5", "-1", ""]) {
      const { deps, caps } = setup(paid());
      expect(await payCall(deps, { ...ORDER, priceTinybars })).toEqual({
        ok: false,
        error: "no_price",
      });
      expect(caps).toEqual([]);
    }
  });

  test("stops before the wallet when the balance is short or the account is not on testnet", async () => {
    const short = setup(paid(), 1_499_999_999n);
    expect(await payCall(short.deps, ORDER)).toEqual({ ok: false, error: "insufficient_balance" });
    expect(short.urls).toEqual([]);
    const missing = setup(paid(), null);
    expect(await payCall(missing.deps, ORDER)).toEqual({ ok: false, error: "mainnet_account" });
    expect(missing.urls).toEqual([]);
  });

  test("names each way the call can fail", async () => {
    const cases: [Response | Error, string][] = [
      [new Error("Failed to create payment payload: wallet: User rejected."), "wallet_rejected"],
      [new Error("All payment requirements were rejected by spendControls"), "price_above_promise"],
      [Response.json({ error: "promise_invalid" }, { status: 424 }), "promise_unavailable"],
      [
        Response.json({ reason: "invalid_exact_hedera_payload_preflight_failed" }, { status: 402 }),
        "insufficient_balance",
      ],
      [Response.json({ reason: "invalid_payment" }, { status: 402 }), "payment_rejected"],
      [new Response("boom", { status: 500 }), "failed"],
      [new Response("no escrow header", { status: 200 }), "failed"],
    ];
    for (const [res, error] of cases) {
      expect(await payCall(setup(res).deps, ORDER)).toEqual({ ok: false, error } as never);
    }
  });
});

describe("pickTestnetAccount", () => {
  test("takes the testnet account and refuses mainnet only sessions", () => {
    expect(
      pickTestnetAccount([
        { accountId: "0.0.1", network: "mainnet" },
        { accountId: "0.0.2", network: "testnet" },
      ]),
    ).toEqual({ ok: true, accountId: "0.0.2" });
    expect(pickTestnetAccount([{ accountId: "0.0.1", network: "mainnet" }])).toEqual({
      ok: false,
      error: "mainnet_account",
    });
    expect(pickTestnetAccount([{ accountId: "0.0.1", network: "previewnet" }])).toEqual({
      ok: false,
      error: "wrong_network",
    });
  });
});

describe("errorKind", () => {
  test("reads a closed pairing modal and a wallet on the wrong chain", () => {
    expect(errorKind(new Error("User rejected pairing"))).toBe("wallet_rejected");
    expect(errorKind(new Error("wallet: unsupported chain hedera:testnet"))).toBe("wrong_network");
    expect(errorKind("something else")).toBe("failed");
  });
});

describe("readTestnetBalance", () => {
  test("reads tinybars from the testnet mirror node and null for an unknown account", async () => {
    const seen: string[] = [];
    const get = (body: Response) =>
      (async (u: RequestInfo | URL) => {
        seen.push(String(u));
        return body;
      }) as typeof fetch;
    expect(
      await readTestnetBalance("0.0.5005", get(Response.json({ balance: { balance: 2500 } }))),
    ).toBe(2500n);
    expect(seen[0]).toBe("https://testnet.mirrornode.hedera.com/api/v1/accounts/0.0.5005");
    expect(await readTestnetBalance("0.0.5005", get(new Response("", { status: 404 })))).toBe(null);
    await expect(
      readTestnetBalance("0.0.5005", get(new Response("", { status: 503 }))),
    ).rejects.toThrow("503");
  });
});
