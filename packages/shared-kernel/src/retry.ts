// Adapters sort every outside failure into one of these two, so retry logic never parses SDK errors.
export class Transient extends Error {
  override name = "Transient";
}

export class Permanent extends Error {
  override name = "Permanent";
}

export type RetryOptions = {
  readonly attempts: number;
  readonly baseMs: number;
  readonly maxMs: number;
  readonly isRetryable?: (e: unknown) => boolean;
};

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const withRetry = async <T>(fn: () => Promise<T>, o: RetryOptions): Promise<T> => {
  const retryable = o.isRetryable ?? ((e: unknown) => e instanceof Transient);
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= o.attempts || !retryable(e)) throw e;
      // Full jitter keeps two workers that failed together from retrying together.
      const cap = Math.min(o.maxMs, o.baseMs * 2 ** (attempt - 1));
      await sleep(Math.floor(Math.random() * cap));
    }
  }
};

export const withTimeout = <T>(work: Promise<T>, ms: number, what: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Transient(`${what} took longer than ${ms} ms`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
};
