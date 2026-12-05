import { describe, expect, test } from "bun:test";
import {
  add,
  feeOf,
  formatHbar,
  formatHbarRounded,
  formatSignedHbar,
  formatUsdPerHbar,
  parseMinor,
  sub,
  tinybar,
  usdc6,
  usdOfTinybars,
} from "../src/money.ts";

describe("feeOf", () => {
  test("two percent of 5 HBAR is 0.1 HBAR", () => {
    expect(feeOf(tinybar(500_000_000n), 200n).minor).toBe(10_000_000n);
  });
  test("rounds down below one minor unit", () => {
    expect(feeOf(tinybar(49n), 200n).minor).toBe(0n);
  });
  test("rounds down, never up", () => {
    expect(feeOf(tinybar(99n), 200n).minor).toBe(1n);
  });
  test("keeps the asset of the price", () => {
    expect(feeOf(usdc6("0.0.429274", 1_000_000n), 200n).asset).toEqual({
      hts: "0.0.429274",
      decimals: 6,
    });
  });
});

describe("constructors", () => {
  test("tinybar rejects a negative amount", () => {
    expect(() => tinybar(-1n)).toThrow(RangeError);
  });
  test("usdc6 rejects a negative amount", () => {
    expect(() => usdc6("0.0.429274", -1n)).toThrow(RangeError);
  });
});

describe("parseMinor", () => {
  test("reads a whole number of minor units", () => {
    expect(parseMinor("HBAR", "500000000")).toEqual(tinybar(500_000_000n));
  });
  test("rejects a decimal string", () => {
    expect(() => parseMinor("HBAR", "1.5")).toThrow(RangeError);
  });
  test("rejects a negative string", () => {
    expect(() => parseMinor("HBAR", "-1")).toThrow(RangeError);
  });
  test("rejects an empty string and exponent notation", () => {
    expect(() => parseMinor("HBAR", "")).toThrow(RangeError);
    expect(() => parseMinor("HBAR", "1e9")).toThrow(RangeError);
  });
});

describe("add and sub", () => {
  test("add sums same-asset amounts", () => {
    expect(add(tinybar(2n), tinybar(3n)).minor).toBe(5n);
  });
  test("sub across assets throws", () => {
    expect(() => sub(tinybar(5n), usdc6("0.0.429274", 1n))).toThrow();
  });
  test("add across assets throws", () => {
    expect(() => add(tinybar(5n), usdc6("0.0.429274", 1n))).toThrow();
  });
  test("sub below zero throws", () => {
    expect(() => sub(tinybar(1n), tinybar(2n))).toThrow(RangeError);
  });
  test("sub returns the difference", () => {
    expect(sub(tinybar(5n), tinybar(2n)).minor).toBe(3n);
  });
});

describe("formatHbar", () => {
  test("shows 1.5 for 150 million tinybars", () => {
    expect(formatHbar(tinybar(150_000_000n))).toBe("1.5");
  });
  test("shows whole HBAR without a fraction", () => {
    expect(formatHbar(tinybar(500_000_000n))).toBe("5");
  });
  test("keeps leading zeros of the fraction", () => {
    expect(formatHbar(tinybar(1_050_000n))).toBe("0.0105");
  });
  test("refuses a token amount", () => {
    expect(() => formatHbar(usdc6("0.0.429274", 1n))).toThrow();
  });
});

describe("formatUsdPerHbar", () => {
  test("turns whole cents per whole hbars into a 6 place decimal string", () => {
    expect(formatUsdPerHbar(152728n, 30000n)).toBe("0.050909");
    expect(formatUsdPerHbar(3000000n, 30000n)).toBe("1.000000");
  });
});

describe("usdOfTinybars", () => {
  test("prices tinybars in whole cents at the mirror rate, rounding down", () => {
    // 15 HBAR at 152728 cents per 30000 HBAR is 76.36 cents.
    expect(usdOfTinybars(1_500_000_000n, 152728n, 30000n)).toBe("0.76");
    expect(usdOfTinybars(-1_500_000_000n, 152728n, 30000n)).toBe("-0.76");
  });
});

describe("formatHbarRounded", () => {
  test("pads and rounds to four places by default, half away from zero", () => {
    expect(formatHbarRounded(1_020_000_000n)).toBe("10.2000");
    expect(formatHbarRounded(1_431_157_728n)).toBe("14.3116");
    expect(formatHbarRounded(-419_326_746n)).toBe("-4.1933");
    expect(formatHbarRounded(120_000n)).toBe("0.0012");
    expect(formatHbarRounded(4_000n)).toBe("0.0000");
    expect(formatHbarRounded(1_999_950n, 2)).toBe("0.02");
  });

  test("formatSignedHbar keeps every tinybar and the sign", () => {
    expect(formatSignedHbar(-419_326_746n)).toBe("-4.19326746");
    expect(formatSignedHbar(30_000_000n)).toBe("0.3");
  });
});
