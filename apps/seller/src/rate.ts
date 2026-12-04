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
    // A fresh stamp on a rate 50 percent above the real one: it passes every promised field and
    // freshness rule, and only a check against an outside price can tell it is wrong.
    async sus(): Promise<Rate> {
      const r = await fetchRate();
      return { hbarUsd: formatUsdPerHbar(r.cents * 3n, r.hbars * 2n), asOf: now().toISOString() };
    },
    async cached(): Promise<Rate> {
      return this.boot();
    },
  };
};
