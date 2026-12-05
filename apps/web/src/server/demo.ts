export type DemoKind = "good" | "stale" | "sus" | "silent";
const KINDS: ReadonlySet<string> = new Set<DemoKind>(["good", "stale", "sus", "silent"]);
export type DemoResult = {
  readonly status: number;
  readonly escrowId: string | null;
  readonly verdict: string | null;
  readonly error?: string;
};
export type DemoPay = (sellerName: string, origin: string) => Promise<DemoResult>;
export type DemoOutcome = Promise<DemoResult> | "unknown" | "limited";

// A double click must not pay twice: presses inside this window share the first payment.
const DEDUPE_MS = 5_000;
// The demo buyer's balance is shared by every visitor, so the page can spend only this much per hour.
export const DEMO_RUNS_PER_HOUR = 60;
const HOUR_MS = 3_600_000;

// The origin is fixed at build time from configuration, never taken from a request,
// so a forged Host header cannot point the demo buyer's payment at another server.
export const demoRunner = (
  pay: DemoPay,
  sellers: Readonly<Record<DemoKind, string>>,
  origin: string,
  now: () => number = Date.now,
) => {
  const running = new Map<DemoKind, { at: number; result: Promise<DemoResult> }>();
  const paidAt: number[] = [];
  return (kind: string): DemoOutcome => {
    if (!KINDS.has(kind)) return "unknown";
    const t = now();
    const last = running.get(kind as DemoKind);
    if (last && t - last.at < DEDUPE_MS) return last.result;
    while (paidAt.length > 0 && t - (paidAt[0] ?? t) >= HOUR_MS) paidAt.shift();
    if (paidAt.length >= DEMO_RUNS_PER_HOUR) return "limited";
    paidAt.push(t);
    const result = pay(sellers[kind as DemoKind], origin);
    running.set(kind as DemoKind, { at: t, result });
    return result;
  };
};
