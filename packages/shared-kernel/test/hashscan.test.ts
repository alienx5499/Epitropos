import { describe, expect, test } from "bun:test";
import { hashscanAccount, hashscanSchedule, hashscanTopic, hashscanTx } from "../src/hashscan.ts";

describe("hashscan links", () => {
  test("an sdk transaction id becomes the dashed HashScan form", () => {
    expect(hashscanTx("0.0.123@1796210730.357446106")).toBe(
      "https://hashscan.io/testnet/transaction/0.0.123-1796210730-357446106",
    );
  });

  test("a consensus timestamp, as a scheduled refund has, links as is", () => {
    expect(hashscanTx("1796218736.012106881")).toBe(
      "https://hashscan.io/testnet/transaction/1796218736.012106881",
    );
  });

  test("schedule, account and topic pages", () => {
    expect(hashscanSchedule("0.0.5")).toBe("https://hashscan.io/testnet/schedule/0.0.5");
    expect(hashscanAccount("0.0.6")).toBe("https://hashscan.io/testnet/account/0.0.6");
    expect(hashscanTopic("0.0.7")).toBe("https://hashscan.io/testnet/topic/0.0.7");
  });
});
