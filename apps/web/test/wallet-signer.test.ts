import { describe, expect, test } from "bun:test";
import { Transaction, TransferTransaction } from "@hiero-ledger/sdk";
import type { PaymentRequirements } from "@x402/core/types";
import { walletSigner } from "../src/lib/wallet-signer.ts";

const requirements: PaymentRequirements = {
  scheme: "exact",
  network: "hedera:testnet",
  asset: "0.0.0",
  amount: "1500000000",
  payTo: "0.0.11640687",
  maxTimeoutSeconds: 60,
  extra: { feePayer: "0.0.9185802" },
};

describe("walletSigner", () => {
  test("hands the wallet an unsigned frozen transfer and returns its signed bytes untouched", async () => {
    let seen: Uint8Array | null = null;
    const signed = new Uint8Array([1, 2, 3, 4]);
    const signer = walletSigner("0.0.5005", async (bytes) => {
      seen = bytes;
      return signed;
    });
    const out = await signer.createPartiallySignedTransferTransaction(requirements);
    expect(out).toBe(Buffer.from(signed).toString("base64"));

    const tx = Transaction.fromBytes(seen ?? new Uint8Array()) as TransferTransaction;
    expect(tx).toBeInstanceOf(TransferTransaction);
    // The facilitator pays the network fee, so its account starts the transaction id.
    expect(tx.transactionId?.accountId?.toString()).toBe("0.0.9185802");
    const moves = new Map(
      [...tx.hbarTransfers].map(([a, h]) => [a.toString(), h.toTinybars().toString()]),
    );
    expect(moves.get("0.0.5005")).toBe("-1500000000");
    expect(moves.get("0.0.11640687")).toBe("1500000000");
    const signatures = [...tx.getSignatures().values()].flatMap((byTx) => [...byTx.values()]);
    expect(signatures.every((m) => m.size === 0)).toBe(true);
  });

  test("refuses requirements with no fee payer", async () => {
    const signer = walletSigner("0.0.5005", async (b) => b);
    const bad = { ...requirements, extra: {} };
    await expect(signer.createPartiallySignedTransferTransaction(bad)).rejects.toThrow("feePayer");
  });

  test("refuses anything but HBAR on hedera:testnet", async () => {
    const signer = walletSigner("0.0.5005", async (b) => b);
    await expect(
      signer.createPartiallySignedTransferTransaction({ ...requirements, asset: "0.0.429274" }),
    ).rejects.toThrow();
    await expect(
      signer.createPartiallySignedTransferTransaction({
        ...requirements,
        network: "hedera:mainnet",
      }),
    ).rejects.toThrow();
  });
});
