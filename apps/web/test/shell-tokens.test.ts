import { expect, test } from "bun:test";
import { shellTokens } from "../src/lib/shell-tokens.ts";

const kinds = (line: string) =>
  shellTokens(line)
    .filter((t) => t.kind !== "space")
    .map((t) => [t.kind, t.text]);

test("commands start a line or follow &&, and flags, args and operators are told apart", () => {
  expect(kinds("git clone https://x/y epitropos && cd epitropos &&")).toEqual([
    ["cmd", "git"],
    ["arg", "clone"],
    ["arg", "https://x/y"],
    ["arg", "epitropos"],
    ["op", "&&"],
    ["cmd", "cd"],
    ["arg", "epitropos"],
    ["op", "&&"],
  ]);
  expect(kinds("bun main.ts --seller a.eth")).toEqual([
    ["cmd", "bun"],
    ["arg", "main.ts"],
    ["flag", "--seller"],
    ["arg", "a.eth"],
  ]);
});

test("env assignments split into name and value, and placeholders keep their spaces", () => {
  expect(kinds("ID=0.0.<yours> KEY=<your ECDSA key> RUN_LIVE=1")).toEqual([
    ["env", "ID="],
    ["arg", "0.0."],
    ["placeholder", "<yours>"],
    ["env", "KEY="],
    ["placeholder", "<your ECDSA key>"],
    ["env", "RUN_LIVE="],
    ["arg", "1"],
  ]);
  expect(kinds("A=<b> bun x")[2]).toEqual(["cmd", "bun"]);
});

test("the tokens join back into the exact line", () => {
  const line = "A=<b c> bun x --via https://h/api/call/ && cd d";
  expect(
    shellTokens(line)
      .map((t) => t.text)
      .join(""),
  ).toBe(line);
});
