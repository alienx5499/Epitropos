import { formatUsdPerHbar } from "@epitropos/shared-kernel";

export type Rate = { hbarUsd: string; asOf: string };
export type ExchangeRate = { cents: bigint; hbars: bigint };

const TTL_MS = 10_000;

export const rateSource = (fetchRate: () => Promise<ExchangeRate>, now: () => Date) => {
  let live: { rate: Rate; at: number } | null = null;
  let snapshot: Rate | null = null;
  const read = async (): Promise<Rate> => {
    const r = await fetchRate();
    return { hbarUsd: formatUsdPerHbar(r.cents, r.hbars), asOf: now().toISOString() };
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
