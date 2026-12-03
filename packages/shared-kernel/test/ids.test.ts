import { expect, test } from "bun:test";
import { parseAccountId, parsePaymentId } from "../src/ids.ts";

test("parseAccountId accepts a shard.realm.num id", () => {
  expect<string>(parseAccountId("0.0.12")).toBe("0.0.12");
});
test("parseAccountId rejects a non numeric id", () => {
  expect(() => parseAccountId("0.0.x")).toThrow(RangeError);
});
test("parseAccountId rejects extra text around the id", () => {
  expect(() => parseAccountId(" 0.0.12")).toThrow(RangeError);
  expect(() => parseAccountId("0.0.12\n")).toThrow(RangeError);
});
test("parsePaymentId accepts a Hedera transaction id", () => {
  expect<string>(parsePaymentId("0.0.123@1796210730.357446106")).toBe(
    "0.0.123@1796210730.357446106",
  );
});
test("parsePaymentId rejects an empty string", () => {
  expect(() => parsePaymentId("")).toThrow(RangeError);
});
