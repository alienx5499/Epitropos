import { describe, expect, test } from "bun:test";
import { parseAccountId } from "@epitropos/shared-kernel";
import { AccountId, Client } from "@hiero-ledger/sdk";

// The checksum maths lives in the shared kernel without the SDK; the SDK is the referee here.
const sdkChecksum = (id: string) =>
  AccountId.fromString(id).toStringWithChecksum(Client.forTestnet()).split("-")[1] ?? "";

describe("account ids with a HIP-15 checksum", () => {
  test("a testnet id with its checksum, as HashPack shows it, parses to the plain id", () => {
    for (const id of ["0.0.3", "0.0.11640687", "0.0.11644776", "0.0.9185802", "0.0.123456"]) {
      expect(parseAccountId(`${id}-${sdkChecksum(id)}`)).toBe(id as never);
    }
  });

  test("a wrong checksum is refused, so a mistyped id never passes", () => {
    const good = sdkChecksum("0.0.11644776");
    const bad = good === "aaaaa" ? "aaaab" : "aaaaa";
    expect(() => parseAccountId(`0.0.11644776-${bad}`)).toThrow(/checksum/);
    // One digit off keeps a checksum that no longer matches.
    expect(() => parseAccountId(`0.0.11644777-${good}`)).toThrow(/checksum/);
  });

  test("plain ids still parse as before", () => {
    expect(parseAccountId("0.0.7001")).toBe("0.0.7001" as never);
    expect(() => parseAccountId("0.0.7001-abc")).toThrow();
  });
});
