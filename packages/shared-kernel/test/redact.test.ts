import { describe, expect, test } from "bun:test";
import { safeErrorText } from "../src/redact.ts";

describe("safeErrorText", () => {
  test("drops every URL, keys in path or query included, and keeps the rest", () => {
    const e = new Error(
      "HTTP request failed. URL: https://eth-sepolia.g.alchemy.com/v2/SECRETKEY Details: wss://x.io/?key=K2",
    );
    const text = safeErrorText(e);
    expect(text).toBe("HTTP request failed. URL: [url] Details: [url]");
    expect(text).not.toContain("SECRETKEY");
  });

  test("non-errors are stringified the same way", () => {
    expect(safeErrorText("down at http://10.0.0.1:8545")).toBe("down at [url]");
  });
});
