export type DemoKind = "good" | "stale";
export type DemoResult = {
  readonly status: number;
  readonly escrowId: string | null;
  readonly verdict: string | null;
  readonly error?: string;
};
export type DemoPay = (sellerName: string, origin: string) => Promise<DemoResult>;

// A double click must not pay twice: presses inside this window share the first payment.
const DEDUPE_MS = 5_000;

export const demoRunner = (
  pay: DemoPay,
  sellers: Readonly<Record<DemoKind, string>>,
  now: () => number = Date.now,
) => {
  const running = new Map<DemoKind, { at: number; result: Promise<DemoResult> }>();
  return (kind: string, origin: string): Promise<DemoResult> | null => {
    if (kind !== "good" && kind !== "stale") return null;
    const last = running.get(kind);
    if (last && now() - last.at < DEDUPE_MS) return last.result;
    const result = pay(sellers[kind], origin);
    running.set(kind, { at: now(), result });
    return result;
  };
};
