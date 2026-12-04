import { describe, expect, test } from "bun:test";
import { deployLines, deployMode, estimateLines, parseBytecode } from "./receipts-contract.ts";

describe("deployMode", () => {
  test("stays a dry run unless RUN_LIVE is 1", () => {
    expect(deployMode([], {})).toBe("dry");
    expect(deployMode([], { RUN_LIVE: "" })).toBe("dry");
    expect(deployMode([], { RUN_LIVE: "true" })).toBe("dry");
    expect(deployMode([], { RUN_LIVE: "1" })).toBe("live");
  });

  test("--dry-run wins over RUN_LIVE", () => {
    expect(deployMode(["--dry-run"], { RUN_LIVE: "1" })).toBe("dry");
  });

  test("refuses unknown arguments", () => {
    expect(() => deployMode(["--send"], { RUN_LIVE: "1" })).toThrow("unknown argument --send");
  });
});

describe("parseBytecode", () => {
  test("reads bytecode.object from the forge artifact", () => {
    const artifact = JSON.stringify({ abi: [], bytecode: { object: "0x6080604052" } });
    expect(parseBytecode(artifact)).toBe("0x6080604052");
  });

  test("a missing file says how to build it", () => {
    expect(() => parseBytecode(null)).toThrow("forge build");
  });

  test("rejects non-JSON, an empty object and odd hex", () => {
    expect(() => parseBytecode("not json")).toThrow("is not JSON");
    expect(() => parseBytecode(JSON.stringify({ bytecode: { object: "0x" } }))).toThrow(
      "no deploy bytecode",
    );
    expect(() => parseBytecode(JSON.stringify({ bytecode: { object: "0x608" } }))).toThrow(
      "no deploy bytecode",
    );
    expect(() => parseBytecode(JSON.stringify({ abi: [] }))).toThrow("no deploy bytecode");
  });
});

describe("output", () => {
  test("the estimate names gas and sats", () => {
    expect(estimateLines({ gasUsed: 200_000, gasLimit: 240_000n, fee: 240n })).toEqual([
      "simulated deploy: 200000 gas",
      "gas limit with headroom: 240000, at most 240 sats",
    ]);
  });

  test("the deploy prints the env line and both explorer links", () => {
    const addr = "0x1111111111111111111111111111111111111111";
    expect(deployLines(addr, "abc123")).toEqual([
      `TACHI_RECEIPTS_ADDRESS=${addr}`,
      `contract: https://signet.tachibtcscan.com/evm/contract/${addr}`,
      "deploy tx: https://signet.tachibtcscan.com/evm/tx/abc123",
    ]);
  });
});
