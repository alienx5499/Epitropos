// Runs `tick` now and then every `ms` until it returns true or the returned stop is called. A tick
// that throws (one dropped request) is tried again next time instead of ending the loop.
export const pollUntil = (tick: () => Promise<boolean>, ms: number): (() => void) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    let done = false;
    try {
      done = await tick();
    } catch {
      // Retried on the next tick.
    }
    if (!stopped && !done) timer = setTimeout(run, ms);
  };
  void run();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
