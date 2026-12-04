import { describe, expect, test } from "bun:test";
import { RECEIPT_ONCHAIN } from "@epitropos/escrow";
import type { Anchor, OnChainReceipt, ReceiptReader } from "@epitropos/escrow/infrastructure";
import { Transient } from "@epitropos/shared-kernel";
import { UNAVAILABLE, type VerifyDeps, verifyReceipt } from "../src/server/receipt-verify.ts";

const ID = "0.0.123@1796210730.1";
const CONTRACT = "0x1111111111111111111111111111111111111111";
const TX = "ab".repeat(32);
const DECISION = `0x${"cd".repeat(32)}`;

const onChain: OnChainReceipt = {
  digest: `0x${"ef".repeat(32)}`,
  decisionHash: DECISION,
  verdict: "cancelled_by_agent",
};

const setup = (
  patch: { receipt?: OnChainReceipt | null; tx?: string | null; anchor?: Anchor | null } = {},
  overrides: Partial<VerifyDeps> = {},
) => {
  const reads: string[] = [];
  const reader: ReceiptReader = {
    read: async (id) => {
      reads.push(id);
      return patch.receipt === undefined ? onChain : patch.receipt;
    },
    anchor: async () => patch.anchor ?? null,
  };
  const deps: VerifyDeps = {
    contract: CONTRACT,
    reader,
    receiptTx: async () => (patch.tx === undefined ? TX : patch.tx),
    ...overrides,
  };
  return { deps, reads };
};

describe("verifyReceipt", () => {
  test("returns the verdict, decision hash and both explorer links", async () => {
    const { deps, reads } = setup();
    const res = await verifyReceipt(deps, encodeURIComponent(ID));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      escrowId: ID,
      verdict: "cancelled_by_agent",
      decisionHash: DECISION,
      digest: onChain.digest,
      tx: `https://signet.tachibtcscan.com/tx/${TX}`,
      contract: `https://signet.tachibtcscan.com/evm/contract/${CONTRACT}`,
    });
    expect(reads).toEqual([ID]);
  });

  test("adds the Bitcoin anchor only when the node has one", async () => {
    const { deps } = setup({ anchor: { btcHeight: 900_000, btcTimestamp: 1_790_000_000 } });
    const body = (await (await verifyReceipt(deps, ID)).json()) as Record<string, unknown>;
    expect(body).toMatchObject({ btcHeight: 900_000, btcTimestamp: 1_790_000_000 });
  });

  test("a receipt found already on chain has no tx link", async () => {
    const { deps } = setup({ tx: RECEIPT_ONCHAIN });
    const body = (await (await verifyReceipt(deps, ID)).json()) as { tx: string | null };
    expect(body.tx).toBeNull();
  });

  test("503 with a fixed message when the contract address is unset", async () => {
    const { deps, reads } = setup({}, { contract: null });
    const res = await verifyReceipt(deps, ID);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: UNAVAILABLE });
    expect(reads).toEqual([]);
  });

  test("404 when the contract holds no receipt, 400 for a malformed id", async () => {
    expect((await verifyReceipt(setup({ receipt: null }).deps, ID)).status).toBe(404);
    const { deps, reads } = setup();
    expect((await verifyReceipt(deps, "not-an-id")).status).toBe(400);
    expect(reads).toEqual([]);
  });

  test("502 when the chain cannot be read", async () => {
    const { deps } = setup();
    const failing: VerifyDeps = {
      ...deps,
      reader: {
        read: async () => {
          throw new Transient("timed out");
        },
        anchor: async () => null,
      },
    };
    expect((await verifyReceipt(failing, ID)).status).toBe(502);
  });
});
