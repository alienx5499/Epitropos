import { describe, expect, test } from "bun:test";
import { countdown } from "../src/lib/countdown.ts";

const expires = new Date("2026-12-06T10:03:00Z");
const at = (secBefore: number) => new Date(expires.getTime() - secBefore * 1000);

describe("countdown", () => {
  test("shows minutes and zero padded seconds left", () => {
    expect(countdown(expires, at(161))).toBe("2:41");
    expect(countdown(expires, at(9))).toBe("0:09");
  });

  test("rounds a part second up, so it reaches 0:00 only at expiry", () => {
    expect(countdown(expires, new Date(expires.getTime() - 400))).toBe("0:01");
  });

  test("never goes below zero once the clock has run out", () => {
    expect(countdown(expires, at(-30))).toBe("0:00");
  });
});
