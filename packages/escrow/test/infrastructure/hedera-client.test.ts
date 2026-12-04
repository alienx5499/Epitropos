import { describe, expect, test } from "bun:test";
import { PrivateKey } from "@hiero-ledger/sdk";
import { hederaClient } from "../../src/infrastructure/hedera/client.ts";

describe("hederaClient", () => {
  test("gives each request more time than one gRPC attempt, as the SDK requires", () => {
    const client = hederaClient("0.0.11640687", PrivateKey.generateECDSA().toStringRaw());
    try {
      expect(client.requestTimeout).toBeGreaterThan(client.grpcDeadline);
    } finally {
      client.close();
    }
  });
});
