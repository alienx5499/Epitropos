export type Rate = { hbarUsd: string; asOf: string };
export type ExchangeRate = { cents: bigint; hbars: bigint };

const TTL_MS = 10_000;

// USD per HBAR to six places, from the integer ratio the mirror node publishes.
export const formatUsd = (cents: bigint, hbars: bigint): string => {
  const micros = (cents * 10_000n) / hbars;
  const whole = micros / 1_000_000n;
  return `${whole}.${(micros % 1_000_000n).toString().padStart(6, "0")}`;
};

export const rateSource = (fetchRate: () => Promise<ExchangeRate>, now: () => Date) => {
  let live: { rate: Rate; at: number } | null = null;
  let snapshot: Rate | null = null;
  const read = async (): Promise<Rate> => {
    const r = await fetchRate();
    return { hbarUsd: formatUsd(r.cents, r.hbars), asOf: now().toISOString() };
  };
  return {
    async live(): Promise<Rate> {
      const t = now().getTime();
      if (!live || t - live.at >= TTL_MS) live = { rate: await read(), at: t };
      return live.rate;
    },
    // A real rate taken once at boot: true data, honestly stamped, that goes stale on its own.
    async boot(): Promise<Rate> {
      snapshot ??= await read();
      return snapshot;
    },
    async cached(): Promise<Rate> {
      return this.boot();
    },
  };
};
