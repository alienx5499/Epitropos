import { describe, expect, test } from "bun:test";
import { siteLock } from "../src/server/site-lock.ts";

describe("siteLock", () => {
  test("no key configured means the lock is off", () => {
    expect(siteLock(undefined, "/", null, undefined)).toBe("open");
  });

  test("payments, sellers and discovery stay open while pages are locked", () => {
    for (const p of [
      "/api/call/weather.epitropos.eth",
      "/api/ledger",
      "/seller/rate",
      "/.well-known/x",
    ]) {
      expect(siteLock("k3y", p, null, undefined)).toBe("open");
    }
  });

  test("pages and art are locked without the key", () => {
    for (const p of ["/", "/ledger", "/integrate", "/art/hero.webp"]) {
      expect(siteLock("k3y", p, null, undefined)).toBe("locked");
    }
    expect(siteLock("k3y", "/", "wrong", "wrong")).toBe("locked");
  });

  test("the key in the query unlocks once, then the cookie keeps the site open", () => {
    expect(siteLock("k3y", "/", "k3y", undefined)).toBe("unlock");
    expect(siteLock("k3y", "/ledger", null, "k3y")).toBe("open");
  });
});
