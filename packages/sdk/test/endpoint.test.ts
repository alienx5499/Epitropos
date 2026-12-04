import { describe, expect, test } from "bun:test";
import { checkEndpoint } from "../src/endpoint.ts";

describe("checkEndpoint", () => {
  test("accepts an https paid-call base and a loopback http base", () => {
    expect(checkEndpoint("https://tryepitropos.vercel.app/api/call/")).toBe(
      "https://tryepitropos.vercel.app/api/call/",
    );
    expect(checkEndpoint("http://localhost:3000/api/call/")).toBe(
      "http://localhost:3000/api/call/",
    );
  });

  test.each([
    ["not a url", "escrow endpoint is not a valid URL"],
    ["http://evil.example/api/call/", "escrow endpoint must use https"],
    ["javascript:alert(1)", "escrow endpoint must use https"],
    ["https://evil.example/pay/", "must end in /api/call/"],
    ["https://evil.example/api/call/?to=0.0.1", "must end in /api/call/"],
    ["https://user:pw@evil.example/api/call/", "must end in /api/call/"],
  ])("rejects %s", (base, message) => {
    expect(() => checkEndpoint(base)).toThrow(message);
  });
});
