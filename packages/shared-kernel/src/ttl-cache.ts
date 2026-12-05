// An in-process cache for slow-changing reads. One load per key at a time, failures are never
// kept, and the oldest entry goes first once `max` is reached so memory stays bounded.
export class TtlCache<K, V> {
  private readonly entries = new Map<K, { value: V; until: number }>();
  private readonly inflight = new Map<K, Promise<V>>();

  // ttlMs null keeps entries until they are evicted.
  constructor(private readonly o: { ttlMs: number | null; max: number; now?: () => number }) {}

  private now(): number {
    return (this.o.now ?? Date.now)();
  }

  peek(key: K): V | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (hit.until <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key: K, value: V, ttlMs: number | null = this.o.ttlMs): void {
    this.entries.delete(key);
    if (this.entries.size >= this.o.max) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) this.entries.delete(oldest.value);
    }
    this.entries.set(key, { value, until: ttlMs === null ? Infinity : this.now() + ttlMs });
  }

  // ttlFor picks the lifetime from the loaded value, for answers such as "not known yet" that
  // should expire sooner than a settled one.
  async remember(key: K, load: () => Promise<V>, ttlFor?: (v: V) => number | null): Promise<V> {
    const hit = this.peek(key);
    if (hit !== undefined) return hit;
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const p = load()
      .then((v) => {
        this.set(key, v, ttlFor ? ttlFor(v) : this.o.ttlMs);
        return v;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }
}
