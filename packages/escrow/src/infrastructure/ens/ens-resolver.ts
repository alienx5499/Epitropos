import { type Clock, safeErrorText } from "@epitropos/shared-kernel";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import type { PromiseDirectory } from "../../application/ports.ts";
import { type ParseOptions, type PromiseParse, parsePromise } from "../../domain/promise.ts";
import {
  decodeReputation,
  REPUTATION_KEY,
  type SellerReputation,
} from "../../domain/reputation.ts";

export const PROMISE_KEYS = [
  "agent-context",
  "agent-endpoint[web]",
  "eth.epitropos.promise",
] as const;

export type TextReader = (name: string, key: string) => Promise<string | null>;

const TTL_MS = 60_000;
const MAX_NAMES = 256;

// How long the last good read may stand in for display while the RPC is down.
const MAX_STALE_MS = 5 * 60_000;

type Cached = { value: PromiseParse; reputation: SellerReputation | null; readAt: number };

// `readAt` is when the record was read from ENS; null when it never was. `stale` means the RPC
// failed just now and this is an older read, which only a display may use.
export type PromiseRead = {
  value: PromiseParse;
  // Null when the seller has no valid reputation record yet.
  reputation: SellerReputation | null;
  readAt: Date | null;
  stale: boolean;
};

// A fixed reason: the record text is seller-controlled and never echoed.
export const PRUNED_DETAIL = "seller pruned after repeated failures";

const READ_FAILED: PromiseParse = {
  ok: false,
  reason: "missing_record",
  detail: "ens read failed",
};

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
  private readonly inFlight = new Map<string, Promise<PromiseRead>>();

  constructor(
    private readonly read: TextReader,
    private readonly clock: Clock,
    private readonly options: ParseOptions = {},
  ) {}

  // For quoting and paying: never a stale promise, since its payTo or price may have changed, and
  // never a pruned seller.
  async lookup(names: readonly string[]): Promise<Map<string, PromiseParse>> {
    const reads = await Promise.all(names.map((n) => this.one(n)));
    return new Map(
      names.map((n, i) => {
        const r = reads[i] as PromiseRead;
        if (r.stale) return [n, READ_FAILED];
        if (r.value.ok && r.reputation?.status === "pruned") {
          return [n, { ok: false, reason: "pruned", detail: PRUNED_DETAIL }];
        }
        return [n, r.value];
      }),
    );
  }

  // For display only: may serve the last good read for a few minutes while the RPC is down, and
  // says when that read actually happened.
  display(name: string): Promise<PromiseRead> {
    return this.one(name);
  }

  private one(raw: string): Promise<PromiseRead> {
    let name: string;
    try {
      name = normalize(raw);
    } catch {
      return Promise.resolve({
        value: { ok: false, reason: "bad_field", detail: "not a valid ENS name" },
        reputation: null,
        readAt: null,
        stale: false,
      });
    }
    const hit = this.cache.get(name);
    if (hit && hit.readAt + TTL_MS > this.clock.now().getTime()) {
      return Promise.resolve({
        value: hit.value,
        reputation: hit.reputation,
        readAt: new Date(hit.readAt),
        stale: false,
      });
    }
    const pending = this.inFlight.get(name);
    if (pending) return pending;
    const fetching = this.fetch(name).finally(() => this.inFlight.delete(name));
    this.inFlight.set(name, fetching);
    return fetching;
  }

  private async fetch(name: string): Promise<PromiseRead> {
    let values: (string | null)[];
    try {
      values = await Promise.all([...PROMISE_KEYS, REPUTATION_KEY].map((k) => this.read(name, k)));
    } catch (e) {
      // An RPC hiccup is not the seller's fault, so it is not cached against them. The error can name
      // the RPC URL and its key: only redacted text reaches the log, and none reaches `detail`.
      console.warn(`ens read for ${name} failed: ${safeErrorText(e)}`);
      const last = this.cache.get(name);
      return last && last.readAt + MAX_STALE_MS > this.clock.now().getTime()
        ? {
            value: last.value,
            reputation: last.reputation,
            readAt: new Date(last.readAt),
            stale: true,
          }
        : { value: READ_FAILED, reputation: null, readAt: null, stale: false };
    }
    const [context, endpoint, promise, reputationText] = values;
    const value = parsePromise(
      name,
      { context: context ?? null, endpoint: endpoint ?? null, promise: promise ?? null },
      this.options,
    );
    // A malformed record counts as none: the seller cannot be refused on text nobody wrote.
    const reputation = reputationText ? decodeReputation(reputationText) : null;
    const readAt = this.remember(name, value, reputation);
    return { value, reputation, readAt, stale: false };
  }

  private remember(name: string, value: PromiseParse, reputation: SellerReputation | null): Date {
    this.cache.delete(name);
    if (this.cache.size >= MAX_NAMES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    const readAt = this.clock.now();
    this.cache.set(name, { value, reputation, readAt: readAt.getTime() });
    return readAt;
  }
}
