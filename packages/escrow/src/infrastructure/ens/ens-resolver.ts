import { type Clock, safeErrorText } from "@epitropos/shared-kernel";
import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import type { PromiseDirectory } from "../../application/ports.ts";
import type { ReputationSource, StoredReputation } from "../../application/reputation-writer.ts";
import { type ParseOptions, type PromiseParse, parsePromise } from "../../domain/promise.ts";
import {
  decodeReputation,
  REPUTATION_KEY,
  type SellerReputation,
  unreadableReputation,
  withEffectiveStatus,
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

// What the public ENS mirror said: nothing, something unreadable, or a valid record.
type EnsReputation = { kind: "none" } | { kind: "invalid" } | { kind: "ok"; rep: SellerReputation };

type Cached = { value: PromiseParse; ens: EnsReputation; readAt: number };

// One ENS read of a name, before the store is consulted.
type EnsRead = { value: PromiseParse; ens: EnsReputation; readAt: Date | null; stale: boolean };

// `readAt` is when the record was read from ENS; null when it never was. `stale` means the RPC
// failed just now and this is an older read, which only a display may use.
export type PromiseRead = {
  value: PromiseParse;
  // The store's entry when there is one, else the ENS mirror; null when neither exists. A record
  // that exists but cannot be read shows as pruned, so it is refused rather than trusted.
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

// The name as the store keys it, or "" when it is not a valid ENS name.
const storeKey = (raw: string): string => {
  try {
    return normalize(raw);
  } catch {
    return "";
  }
};

// The store is the source of truth; the ENS mirror counts only when the store has no entry and
// the name is one Epitropos itself writes the record for.
const decide = (
  stored: StoredReputation | undefined,
  ens: EnsReputation,
  mirrored: boolean,
): SellerReputation | null => {
  if (stored) return withEffectiveStatus(stored.rep);
  if (!mirrored) return null;
  if (ens.kind === "invalid") return unreadableReputation();
  return ens.kind === "ok" ? ens.rep : null;
};

export class EnsResolver implements PromiseDirectory {
  private readonly cache = new Map<string, Cached>();
  private readonly inFlight = new Map<string, Promise<EnsRead>>();

  // `reputations` is Epitropos's own record of each seller and wins over the ENS mirror; without
  // it the mirror alone decides. `mirrored` lists the names whose ENS record may stand in for a
  // missing store entry; null trusts every name's record.
  constructor(
    private readonly read: TextReader,
    private readonly clock: Clock,
    private readonly options: ParseOptions = {},
    private readonly reputations: ReputationSource | null = null,
    private readonly mirrored: ReadonlySet<string> | null = null,
    // Sellers whose failures are the point (the stale and suspicious demos): their reputation is
    // still recorded and shown, but a prune never stops them being called.
    private readonly kept: ReadonlySet<string> = new Set(),
  ) {}

  private reputationOf(
    stored: Map<string, StoredReputation> | null | undefined,
    name: string,
    ens: EnsReputation,
  ): SellerReputation | null {
    const key = storeKey(name);
    return decide(stored?.get(key), ens, this.mirrored === null || this.mirrored.has(key));
  }

  // For quoting and paying: never a stale promise, since its payTo or price may have changed, and
  // never a pruned seller. If the store cannot be read, no seller is quoted.
  async lookup(names: readonly string[]): Promise<Map<string, PromiseParse>> {
    const { reads, stored } = await this.gather(names);
    return new Map(
      names.map((n, i): [string, PromiseParse] => {
        const r = reads[i] as EnsRead;
        if (r.stale) return [n, READ_FAILED];
        if (!r.value.ok) return [n, r.value];
        if (stored === null) {
          return [
            n,
            { ok: false, reason: "missing_record", detail: "reputation store unavailable" },
          ];
        }
        const rep = this.reputationOf(stored, n, r.ens);
        return rep?.status === "pruned" && !this.kept.has(storeKey(n))
          ? [n, { ok: false, reason: "pruned", detail: PRUNED_DETAIL }]
          : [n, r.value];
      }),
    );
  }

  // For display only: may serve the last good read for a few minutes while the RPC is down, and
  // says when that read actually happened.
  async display(name: string): Promise<PromiseRead> {
    const { reads, stored } = await this.gather([name]);
    const r = reads[0] as EnsRead;
    const reputation = this.reputationOf(stored, name, r.ens);
    return { value: r.value, reputation, readAt: r.readAt, stale: r.stale };
  }

  // The ENS reads and the store read run together, never one after the other.
  private async gather(names: readonly string[]) {
    const keys = names.map(storeKey).filter((k) => k !== "");
    const [reads, stored] = await Promise.all([
      Promise.all(names.map((n) => this.one(n))),
      this.stored(keys),
    ]);
    return { reads, stored };
  }

  // Null means the store failed, which a quote must treat as "refuse".
  private async stored(keys: string[]): Promise<Map<string, StoredReputation> | null> {
    if (!this.reputations || keys.length === 0) return new Map();
    try {
      return await this.reputations.reputations(keys);
    } catch (e) {
      console.warn(`reputation store read failed: ${safeErrorText(e)}`);
      return null;
    }
  }

  private one(raw: string): Promise<EnsRead> {
    let name: string;
    try {
      name = normalize(raw);
    } catch {
      return Promise.resolve({
        value: { ok: false, reason: "bad_field", detail: "not a valid ENS name" },
        ens: { kind: "none" },
        readAt: null,
        stale: false,
      });
    }
    const hit = this.cache.get(name);
    if (hit && hit.readAt + TTL_MS > this.clock.now().getTime()) {
      return Promise.resolve({
        value: hit.value,
        ens: hit.ens,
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

  private async fetch(name: string): Promise<EnsRead> {
    let values: (string | null)[];
    try {
      values = await Promise.all([...PROMISE_KEYS, REPUTATION_KEY].map((k) => this.read(name, k)));
    } catch (e) {
      // An RPC hiccup is not the seller's fault, so it is not cached against them. The error can name
      // the RPC URL and its key: only redacted text reaches the log, and none reaches `detail`.
      console.warn(`ens read for ${name} failed: ${safeErrorText(e)}`);
      const last = this.cache.get(name);
      return last && last.readAt + MAX_STALE_MS > this.clock.now().getTime()
        ? { value: last.value, ens: last.ens, readAt: new Date(last.readAt), stale: true }
        : { value: READ_FAILED, ens: { kind: "none" }, readAt: null, stale: false };
    }
    const [context, endpoint, promise, reputationText] = values;
    const value = parsePromise(
      name,
      { context: context ?? null, endpoint: endpoint ?? null, promise: promise ?? null },
      this.options,
    );
    // Present but unreadable, out of range or inconsistent: fail closed, never treat as absent.
    let ens: EnsReputation = { kind: "none" };
    if (reputationText) {
      const rep = decodeReputation(reputationText, this.clock.now());
      ens = rep ? { kind: "ok", rep } : { kind: "invalid" };
    }
    const readAt = this.remember(name, value, ens);
    return { value, ens, readAt, stale: false };
  }

  private remember(name: string, value: PromiseParse, ens: EnsReputation): Date {
    this.cache.delete(name);
    if (this.cache.size >= MAX_NAMES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    const readAt = this.clock.now();
    this.cache.set(name, { value, ens, readAt: readAt.getTime() });
    return readAt;
  }
}
