import { describe, expect, test } from "bun:test";
import { PrivateKey, Transaction, TransferTransaction } from "@hiero-ledger/sdk";
import type { PaymentRequirements } from "@x402/core/types";
import { connectorSignBytes, walletSigner } from "../src/lib/wallet-signer.ts";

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
    // A WalletConnect wallet signs one node's body, so the transfer must name one node only.
    expect(tx.nodeAccountIds?.map(String)).toEqual(["0.0.3"]);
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

describe("connectorSignBytes", () => {
  const unsigned = async () => {
    let bytes: Uint8Array = new Uint8Array();
    await walletSigner("0.0.5005", async (b) => {
      bytes = b;
      return b;
    }).createPartiallySignedTransferTransaction(requirements);
    return bytes;
  };

  test("asks the connector to sign for the testnet account and returns the signed bytes", async () => {
    const key = PrivateKey.generateED25519();
    const asked: string[] = [];
    const connector = {
      signTransaction: async (p: { signerAccountId: string; transactionBody: Transaction }) => {
        asked.push(p.signerAccountId);
        return p.transactionBody.sign(key);
      },
    };
    const out = await connectorSignBytes(connector, "0.0.5005")(await unsigned());
    expect(asked).toEqual(["hedera:testnet:0.0.5005"]);
    expect(key.publicKey.verifyTransaction(Transaction.fromBytes(out))).toBe(true);
  });

  test("keeps the wallet's own words when it rejects with a plain object", async () => {
    const connector = {
      signTransaction: () => Promise.reject({ code: 5000, message: "User rejected." }),
    };
    await expect(connectorSignBytes(connector, "0.0.5005")(await unsigned())).rejects.toThrow(
      "wallet: User rejected.",
    );
  });

  test("refuses an answer that is not a signed transaction", async () => {
    const connector = { signTransaction: async () => ({ signatureMap: "" }) };
    await expect(connectorSignBytes(connector, "0.0.5005")(await unsigned())).rejects.toThrow(
      "no signed transaction",
    );
  });
});
