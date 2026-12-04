import { describe, expect, test } from "bun:test";
import { encodeAbiParameters, type Hex, zeroAddress } from "viem";
import { paymentPreference } from "./ens-payment.ts";
import { type PublishInput, publish, type Rpc } from "./ens-publish.ts";
import { REQUIRED_SELECTORS } from "./ens-v2.ts";

const OWNER = "0x1A4Ea0e9Fe01386841b176a118f6B4418b039A4A" as Hex;
const AGENT = "0x00000000000000000000000000000000000000a1" as Hex;
const PROXY = "0x00000000000000000000000000000000000000b2" as Hex;

const allSelectors = `0x${Object.values(REQUIRED_SELECTORS)
  .flat()
  .map((s) => s.id.slice(2))
  .join("")}` as Hex;

const fakeRpc = (over: Partial<Record<string, unknown>> = {}) => {
  const sent: unknown[] = [];
  const rpc = {
    getCode: async () => allSelectors,
    readContract: async (a: { functionName: string }) =>
      a.functionName === "getState"
        ? { status: 2, expiry: 1985607660n, latestOwner: OWNER, tokenId: 1n, resource: 1n }
        : zeroAddress,
    call: async () => ({ data: encodeAbiParameters([{ type: "address" }], [PROXY]) }),
    estimateGas: async () => 100_000n,
    getGasPrice: async () => 1_000_000_000n,
    waitForTransactionReceipt: async () => ({ status: "success", gasUsed: 1n }),
    getEnsText: async () => "x",
    ...over,
  } as unknown as Rpc;
  return { rpc, sent };
};

const input = (rpc: Rpc, log: string[], send = false): PublishInput => ({
  rpc,
  send,
  agent: AGENT,
  escrow: { name: "epitropos.eth", texts: [{ key: "agent-context", value: "x" }] },
  sellers: ["weather", "stale", "sus"].map((l) => ({
    records: { name: `${l}.epitropos.eth`, texts: [{ key: "eth.epitropos.promise", value: "{}" }] },
    asset: "0.0.0",
  })),
  signer: {
    address: OWNER,
    send: async () => {
      throw new Error("a dry run must not send");
    },
  },
  log: (l) => log.push(l),
});

describe("publish dry run", () => {
  test("plans every transaction, sends none, and says who owns what", async () => {
    const { rpc } = fakeRpc();
    const log: string[] = [];
    const plan = await publish(input(rpc, log));
    const whats = plan.map((p) => p.what);
    // parent resolver (deploy + set), subregistry (deploy + set), escrow records, then per seller:
    // resolver deploy, create, records, agent grant.
    expect(plan).toHaveLength(2 + 2 + 1 + 3 * 4);
    for (const n of ["weather", "stale", "sus"]) {
      expect(whats.some((w) => w === `create ${n}.epitropos.eth`)).toBe(true);
      expect(
        whats.some((w) => w.includes(`set eth.epitropos.reputation on ${n}.epitropos.eth`)),
      ).toBe(true);
    }
    expect(plan.every((p) => p.gas === 100_000n)).toBe(true);
    const text = log.join("\n");
    expect(text).toContain("stays owned by");
    expect(text).toContain("eth.epitropos.reputation only");
    expect(text).toContain("gas 100000");
    expect(log.filter((l) => /^\d+\. /.test(l))).toHaveLength(plan.length);
  });

  test("a step that cannot be estimated yet is listed, not dropped", async () => {
    const { rpc } = fakeRpc({
      estimateGas: async () => {
        throw new Error("revert");
      },
    });
    const log: string[] = [];
    const plan = await publish(input(rpc, log));
    expect(plan.every((p) => p.gas === null)).toBe(true);
    expect(log.join("\n")).toContain("not estimable");
  });
});

describe("publish preflight", () => {
  test("aborts when a contract has no code", async () => {
    const { rpc } = fakeRpc({ getCode: async () => "0x" });
    await expect(publish(input(rpc, []))).rejects.toThrow(/redeployed/);
  });

  test("aborts when the deployed ABI lost a selector", async () => {
    const { rpc } = fakeRpc({ getCode: async () => "0x6080" });
    await expect(publish(input(rpc, []))).rejects.toThrow(/no longer has/);
  });

  test("aborts when the name is owned by someone else", async () => {
    const { rpc } = fakeRpc({
      readContract: async () => ({ status: 2, expiry: 1n, latestOwner: AGENT }),
    });
    await expect(publish(input(rpc, []))).rejects.toThrow(/not by the signer/);
  });

  test("aborts when the name is not registered", async () => {
    const { rpc } = fakeRpc({
      readContract: async () => ({ status: 0, expiry: 0n, latestOwner: zeroAddress }),
    });
    await expect(publish(input(rpc, []))).rejects.toThrow(/not registered/);
  });
});

describe("paymentPreference", () => {
  test("native HBAR on Hedera testnet is a chain identifier with no address", () => {
    expect(paymentPreference("0.0.0")).toBe("0x0001000002012800");
  });

  test("an HTS token is its long-zero address on chain 296", () => {
    expect(paymentPreference("0.0.7001")).toBe(
      "0x00010000020128140000000000000000000000000000000000001b59",
    );
  });

  test("rejects a non token id", () => {
    expect(() => paymentPreference("HBAR")).toThrow();
  });
});
