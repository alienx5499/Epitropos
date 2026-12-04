import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { sha256Hex } from "../src/sha256.ts";

const reference = (s: string) => `0x${createHash("sha256").update(s).digest("hex")}`;

describe("sha256Hex", () => {
  test("matches the platform hash across padding boundaries and non-ASCII text", () => {
    const samples = [
      "",
      "abc",
      "a".repeat(55),
      "a".repeat(56),
      "a".repeat(64),
      "a".repeat(1000),
      "naïve ₿",
    ];
    for (const s of samples) expect(sha256Hex(s)).toBe(reference(s));
  });
});
