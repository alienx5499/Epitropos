import { expect, test } from "bun:test";
import * as home from "../src/app/page.tsx";

// Served from the cache and rebuilt in the background, so no ENS read sits on a visitor's request.
test("the home page revalidates every 60 s instead of rendering per request", () => {
  expect(home.revalidate).toBe(60);
  expect("dynamic" in home).toBe(false);
});
