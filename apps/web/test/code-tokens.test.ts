import { describe, expect, test } from "bun:test";
import { codeTokens } from "../src/lib/code-tokens.ts";

const join = (code: string) =>
  codeTokens(code)
    .map((t) => t.text)
    .join("");

describe("codeTokens", () => {
  test("joins back to the exact sample", () => {
    const code = `# install\nimport { a } from "x";\nconst r = await f('y'); // done\ngit clone <repo url> e`;
    expect(join(code)).toBe(code);
  });

  test("names comments, strings, keywords and placeholders", () => {
    const kinds = (code: string) =>
      codeTokens(code)
        .filter((t) => t.kind !== "plain")
        .map((t) => [t.kind, t.text]);
    expect(kinds('const r = "a"; // b')).toEqual([
      ["keyword", "const"],
      ["string", '"a"'],
      ["comment", "// b"],
    ]);
    expect(kinds("git clone <repo url> x")).toEqual([["placeholder", "<repo url>"]]);
    expect(kinds('{ "url": "https://h/a#b" }')).toEqual([
      ["string", '"url"'],
      ["string", '"https://h/a#b"'],
    ]);
  });

  test("the // and # inside a url are not comments", () => {
    const line = "git clone https://github.com/a/b#readme e";
    expect(codeTokens(line).every((t) => t.kind !== "comment")).toBe(true);
    expect(codeTokens("x(); // done").at(-1)).toEqual({ kind: "comment", text: "// done" });
  });

  test("a keyword inside a word stays plain", () => {
    expect(codeTokens("imports constant").every((t) => t.kind === "plain")).toBe(true);
  });
});
