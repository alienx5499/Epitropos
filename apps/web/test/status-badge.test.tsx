import { describe, expect, test } from "bun:test";
import type { DriftReport } from "@epitropos/escrow";
import { renderToStaticMarkup } from "react-dom/server";
import { StatusBadge, StatusBoard } from "../src/components/status-parts.tsx";
import { badgeView, healthViewModel } from "../src/server/status-view.ts";

const now = new Date("2026-12-07T12:00:00Z");
const report = (p: Partial<DriftReport> = {}): DriftReport => ({
  at: "2026-12-07T11:58:00.000Z",
  from: "2026-12-06T11:00:00.000Z",
  until: "2026-12-07T11:58:00.000Z",
  differences: [],
  balance: null,
  healed: [],
  notes: [],
  ...p,
});
const diff = {
  kind: "stuck" as const,
  paymentId: null,
  txId: null,
  scheduleId: null,
  detail: "d",
  fix: null,
};

describe("ledger badge states", () => {
  test("clear and fresh is green and says so in words", () => {
    expect(badgeView(report(), now)).toEqual({
      light: "green",
      text: "All systems normal · checked 2 min ago",
    });
  });

  test("open differences are red with the count", () => {
    expect(badgeView(report({ differences: [diff, diff] }), now)).toEqual({
      light: "red",
      text: "2 differences · checked 2 min ago",
    });
    expect(badgeView(report({ differences: [diff] }), now).text).toStartWith("1 difference ");
  });

  test("stale, healed and partial are yellow, never checked is grey", () => {
    expect(badgeView(report({ at: "2026-12-07T11:00:00.000Z" }), now).light).toBe("yellow");
    expect(badgeView(report({ healed: [{ step: "refunds", fixed: 2 }] }), now).text).toStartWith(
      "Self-healed items",
    );
    expect(badgeView(report({ notes: ["skipped"] }), now).text).toStartWith("Partial check");
    expect(badgeView(null, now)).toEqual({
      light: "grey",
      text: "Not checked against Hedera yet",
    });
  });

  test("the badge is a link to the status page with text beyond the dot", () => {
    const html = renderToStaticMarkup(<StatusBadge {...badgeView(report(), now)} />);
    expect(html).toContain('href="/status"');
    expect(html).toContain('data-light="green"');
    expect(html).toContain("View status →");
    expect(html).toContain('aria-hidden="true"');
  });
});

describe("status board", () => {
  test("shows the banner, each component with a word and its latency", () => {
    const vm = healthViewModel(
      {
        at: "2026-12-07T11:59:00.000Z",
        overall: "yellow",
        components: [
          { key: "a", name: "Hedera testnet", light: "green", text: "reachable", latencyMs: 120 },
          { key: "b", name: "Tachi receipts", light: "grey", text: "not deployed yet" },
        ],
      },
      now,
    );
    const html = renderToStaticMarkup(<StatusBoard vm={vm} />);
    expect(html).toContain("Degraded");
    expect(html).toContain("Last checked 1 min ago");
    expect(html).toContain("Operational");
    expect(html).toContain("Not in use");
    expect(html).toContain("120 ms");
    expect(html.match(/class="component-latency"/g)?.length).toBe(1);
  });
});
