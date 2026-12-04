import { Permanent, Transient } from "@epitropos/shared-kernel";
import type { ReferenceRate } from "../../application/ports.ts";
import type { RateReading } from "../../domain/decision.ts";

const URL_PRICE =
  "https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph&vs_currencies=usd";
const TTL_MS = 60_000;

// CoinGecko's keyless simple price: one reading is shared for a minute, and callers that arrive
// while it is being fetched wait for that same request instead of sending another.
export class CoinGeckoRate implements ReferenceRate {
  private cached: { reading: RateReading; until: number } | null = null;
  private inflight: Promise<RateReading> | null = null;

  constructor(
    private readonly http: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  current(): Promise<RateReading> {
    const t = this.now().getTime();
    if (this.cached && t < this.cached.until) return Promise.resolve(this.cached.reading);
    this.inflight ??= this.load().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async load(): Promise<RateReading> {
    const res = await this.http(URL_PRICE, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Transient(`coingecko price: HTTP ${res.status}`);
    const body = (await res.json()) as Record<string, { usd?: unknown } | undefined>;
    const usd = body["hedera-hashgraph"]?.usd;
    if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0) {
      throw new Permanent("coingecko price: no usable HBAR price");
    }
    const at = this.now();
    const reading = { usdPerHbar: usd, source: "coingecko", at: at.toISOString() };
    this.cached = { reading, until: at.getTime() + TTL_MS };
    return reading;
  }
}
