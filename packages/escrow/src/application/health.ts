import { type Light, worst } from "../domain/health.ts";

export type Reading = {
  readonly light: Light;
  // One fixed line; never a URL, key or raw error text.
  readonly text: string;
  // Set only by probes that make a network call.
  readonly latencyMs?: number;
};

// A read-only check of one part of the system. It may throw; the runner turns that into yellow.
export interface HealthProbe {
  readonly key: string;
  readonly name: string;
  check(): Promise<Reading>;
}

export type ComponentStatus = Reading & { readonly key: string; readonly name: string };

// Plain JSON, so a page can cache it and render it as is.
export type HealthReport = {
  readonly at: string;
  readonly overall: Light;
  readonly components: readonly ComponentStatus[];
};

const NOT_ANSWERING = "not answering";

const settle = async (p: HealthProbe, timeoutMs: number): Promise<ComponentStatus> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Reading>((resolve) => {
    timer = setTimeout(() => resolve({ light: "yellow", text: NOT_ANSWERING }), timeoutMs);
  });
  try {
    return { key: p.key, name: p.name, ...(await Promise.race([p.check(), late])) };
  } catch {
    return { key: p.key, name: p.name, light: "yellow", text: NOT_ANSWERING };
  } finally {
    clearTimeout(timer);
  }
};

// Every probe runs at once, each under its own deadline, so one slow part never hides the rest.
export const checkHealth = async (
  probes: readonly HealthProbe[],
  o: { timeoutMs: number; now: Date },
): Promise<HealthReport> => {
  const components = await Promise.all(probes.map((p) => settle(p, o.timeoutMs)));
  return {
    at: o.now.toISOString(),
    overall: worst(components.map((c) => c.light)),
    components,
  };
};

// Latency of a call, in whole milliseconds.
export const timed = async <T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> => {
  const start = performance.now();
  const value = await work();
  return { value, ms: Math.round(performance.now() - start) };
};
