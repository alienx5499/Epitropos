import { expect, test } from "bun:test";
import { required } from "../src/required.ts";

test("returns a set value and names the variable when it is missing or empty", () => {
  expect(required("A", "x")).toBe("x");
  expect(() => required("A", undefined)).toThrow("missing env var A");
  expect(() => required("A", "")).toThrow("missing env var A");
});
