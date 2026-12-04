import { type Clock, safeErrorText } from "@epitropos/shared-kernel";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import type { PromiseDirectory } from "../../application/ports.ts";
import { type ParseOptions, type PromiseParse, parsePromise } from "../../domain/promise.ts";

export const PROMISE_KEYS = [
  "agent-context",
  "agent-endpoint[web]",
  "eth.epitropos.promise",
] as const;

export type TextReader = (name: string, key: string) => Promise<string | null>;

const TTL_MS = 60_000;
const MAX_NAMES = 256;

type Cached = { value: PromiseParse; readAt: number };

// Reads go through the Universal Resolver; multicall batching folds same-tick reads into one call.
// No retries: viem's default 3 retries turn the 4 s budget into 17 s while an RPC hangs.
export const viemTextReader = (
  rpcUrl: string,
  universalResolverAddress?: `0x${string}`,
): TextReader => {
  const client = createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl, { timeout: 4000, retryCount: 0 }),
    batch: { multicall: true },
  });
  return async (name, key) =>
    (await client.getEnsText({ name, key, universalResolverAddress })) ?? null;
};

export class EnsResolver implements PromiseDirectory {
  private readonly cache = new Map<string, Cached>();
  private readonly inFlight = new Map<string, Promise<PromiseParse>>();

  constructor(
    private readonly read: TextReader,
    private readonly clock: Clock,
    private readonly options: ParseOptions = {},
  ) {}

  async lookup(names: readonly string[]): Promise<Map<string, PromiseParse>> {
    const parsed = await Promise.all(names.map((n) => this.one(n)));
    return new Map(names.map((n, i) => [n, parsed[i] as PromiseParse]));
  }

  private one(raw: string): Promise<PromiseParse> {
    let name: string;
    try {
      name = normalize(raw);
    } catch {
      return Promise.resolve({ ok: false, reason: "bad_field", detail: "not a valid ENS name" });
    }
    const hit = this.cache.get(name);
    if (hit && hit.readAt + TTL_MS > this.clock.now().getTime()) return Promise.resolve(hit.value);
    const pending = this.inFlight.get(name);
    if (pending) return pending;
    const fetching = this.fetch(name).finally(() => this.inFlight.delete(name));
    this.inFlight.set(name, fetching);
    return fetching;
  }

  private async fetch(name: string): Promise<PromiseParse> {
    let values: (string | null)[];
    try {
      values = await Promise.all(PROMISE_KEYS.map((k) => this.read(name, k)));
    } catch (e) {
      // An RPC hiccup is not the seller's fault, so it is not cached against them. The error can name
      // the RPC URL and its key: only redacted text reaches the log, and none reaches `detail`.
      console.warn(`ens read for ${name} failed: ${safeErrorText(e)}`);
      // The last good answer, even expired, beats blaming the seller for an RPC outage.
      const last = this.cache.get(name);
      return last ? last.value : { ok: false, reason: "missing_record", detail: "ens read failed" };
    }
    const [context, endpoint, promise] = values;
    const value = parsePromise(
      name,
      { context: context ?? null, endpoint: endpoint ?? null, promise: promise ?? null },
      this.options,
    );
    this.remember(name, value);
    return value;
  }

  private remember(name: string, value: PromiseParse): void {
    this.cache.delete(name);
    if (this.cache.size >= MAX_NAMES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(name, { value, readAt: this.clock.now().getTime() });
  }
}
