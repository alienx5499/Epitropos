import { safeErrorText } from "@epitropos/shared-kernel";

export type Step = readonly [name: string, run: () => Promise<unknown>];

// Runs the steps one after another, since they write the same rows, at most once per interval and
// never two runs at once in this process. A failing step is logged and the next one still runs.
export const throttledSteps = (
  steps: () => readonly Step[],
  intervalMs: number,
  now: () => number = Date.now,
): (() => Promise<void>) => {
  let last = Number.NEGATIVE_INFINITY;
  let running: Promise<void> | null = null;
  const runAll = async () => {
    for (const [name, run] of steps()) {
      try {
        await run();
      } catch (e) {
        console.warn(`reconcile step ${name} failed: ${safeErrorText(e)}`);
      }
    }
  };
  return () => {
    if (running) return running;
    if (now() - last < intervalMs) return Promise.resolve();
    last = now();
    running = runAll().finally(() => {
      running = null;
    });
    return running;
  };
};
