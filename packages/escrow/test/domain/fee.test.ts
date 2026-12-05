import { describe, expect, test } from "bun:test";
import { add, tinybar, usdc6 } from "@epitropos/shared-kernel";
import { FEE_BPS, MIN_FEE_TINYBARS, refundShare, splitPayment } from "../../src/domain/fee.ts";

describe("splitPayment", () => {
  test("rate is two percent and the floor is 0.25 HBAR", () => {
    expect(FEE_BPS).toBe(200n);
    expect(MIN_FEE_TINYBARS).toBe(25_000_000n);
  });

  test("percent wins above the floor: 1000 HBAR pays 20 HBAR", () => {
    const { fee, seller } = splitPayment(tinybar(100_000_000_000n));
    expect(fee.minor).toBe(2_000_000_000n);
    expect(seller.minor).toBe(98_000_000_000n);
  });

  test("the floor wins below it: 5 HBAR pays 0.25 HBAR, not 0.1", () => {
    const { fee, seller } = splitPayment(tinybar(500_000_000n));
    expect(fee.minor).toBe(25_000_000n);
    expect(seller.minor).toBe(475_000_000n);
  });

  test("the two rules meet at 12.5 HBAR", () => {
    expect(splitPayment(tinybar(1_250_000_000n)).fee.minor).toBe(25_000_000n);
    expect(splitPayment(tinybar(1_250_000_100n)).fee.minor).toBe(25_000_002n);
    expect(splitPayment(tinybar(1_249_999_999n)).fee.minor).toBe(25_000_000n);
  });

  test("a price under the floor gives the whole price as fee, never a negative share", () => {
    const { fee, seller } = splitPayment(tinybar(10_000_000n));
    expect(fee.minor).toBe(10_000_000n);
    expect(seller.minor).toBe(0n);
  });

  test("a token price uses the percent only, since the floor is in tinybars", () => {
    const { fee, seller } = splitPayment(usdc6("0.0.429274", 1_000_000n));
    expect(fee.minor).toBe(20_000n);
    expect(seller.minor).toBe(980_000n);
  });

  test("fee plus seller share equals the price for 1000 prices of both assets", () => {
    let seed = 12345n;
    const next = () => {
      seed = (seed * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n;
      return seed % 100_000_000_000n;
    };
    for (let i = 0; i < 1000; i++) {
      const n = next();
      const price = i % 2 === 0 ? tinybar(n) : usdc6("0.0.429274", n);
      const { fee, seller } = splitPayment(price);
      expect(add(fee, seller)).toEqual(price);
    }
  });
});

describe("refundShare", () => {
  test("a refund from the check returns the price less the same fee a pass keeps", () => {
    const price = tinybar(1_500_000_000n);
    expect(refundShare(price)).toEqual({
      fee: tinybar(30_000_000n),
      buyer: tinybar(1_470_000_000n),
    });
    expect(refundShare(price).fee).toEqual(splitPayment(price).fee);
  });

  test("the floor applies to refunds too, and never makes the refund negative", () => {
    expect(refundShare(tinybar(500_000_000n))).toEqual({
      fee: tinybar(25_000_000n),
      buyer: tinybar(475_000_000n),
    });
    expect(refundShare(tinybar(10_000_000n)).buyer.minor).toBe(0n);
  });
});
