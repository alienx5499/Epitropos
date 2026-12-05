import { describe, expect, test } from "bun:test";
import {
  lastPage,
  MAX_PAGE,
  pageNav,
  pageQuery,
  parsePageNumber,
} from "../../src/application/ledger-pages.ts";

describe("parsePageNumber", () => {
  test("a plain positive integer passes", () => {
    expect(parsePageNumber("1")).toBe(1);
    expect(parsePageNumber("3")).toBe(3);
    expect(parsePageNumber("1000")).toBe(1000);
  });

  test("garbage, zero, negatives and non-integers fall back to page 1", () => {
    const bad = ["", "abc", "0", "-3", "2.5", "1e3", " 4", "4 ", "+2", "0x10", "03", "NaN"];
    for (const raw of [null, undefined, ...bad]) expect(parsePageNumber(raw)).toBe(1);
  });

  test("a huge page is capped; an absurdly long one is just invalid", () => {
    expect(parsePageNumber("1001")).toBe(MAX_PAGE);
    expect(parsePageNumber("99999999999999")).toBe(MAX_PAGE);
    expect(parsePageNumber("9".repeat(400))).toBe(1);
  });
});

describe("page links", () => {
  test("Newer and Older at the first, a middle and the last page", () => {
    expect(pageNav(1, 9)).toEqual({ newer: null, older: 2 });
    expect(pageNav(3, 9)).toEqual({ newer: 2, older: 4 });
    expect(pageNav(9, 9)).toEqual({ newer: 8, older: null });
    expect(pageNav(1, 1)).toEqual({ newer: null, older: null });
  });

  test("the query leaves out defaults and keeps the size", () => {
    expect(pageQuery(1, 10)).toBe("");
    expect(pageQuery(3, 25)).toBe("page=3&size=25");
    expect(pageQuery(3, 10)).toBe("page=3");
    expect(pageQuery(1, 25)).toBe("size=25");
  });

  test("lastPage rounds up and is never below 1", () => {
    expect(lastPage(0, 10)).toBe(1);
    expect(lastPage(10, 10)).toBe(1);
    expect(lastPage(11, 10)).toBe(2);
  });
});
