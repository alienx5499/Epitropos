export type Asset = "HBAR" | { readonly hts: string; readonly decimals: 6 };
export type Money = { readonly minor: bigint; readonly asset: Asset };

const TINYBARS_PER_HBAR = 100_000_000n;
const BPS_DENOMINATOR = 10_000n;

const nonNegative = (minor: bigint): bigint => {
  if (minor < 0n) throw new RangeError("money cannot be negative");
  return minor;
};

const sameAsset = (a: Asset, b: Asset): boolean =>
  a === "HBAR" || b === "HBAR" ? a === b : a.hts === b.hts;

export const tinybar = (n: bigint): Money => ({ minor: nonNegative(n), asset: "HBAR" });

export const usdc6 = (token: string, n: bigint): Money => ({
  minor: nonNegative(n),
  asset: { hts: token, decimals: 6 },
});

// Minor units only: a decimal point here would mean a float slipped in upstream.
export const parseMinor = (asset: Asset, s: string): Money => {
  if (!/^\d+$/.test(s)) throw new RangeError(`not a whole number of minor units: "${s}"`);
  return { minor: BigInt(s), asset };
};

export const feeOf = (m: Money, bps: bigint): Money => ({
  minor: (m.minor * nonNegative(bps)) / BPS_DENOMINATOR,
  asset: m.asset,
});

export const add = (a: Money, b: Money): Money => {
  if (!sameAsset(a.asset, b.asset)) throw new TypeError("asset mismatch");
  return { minor: a.minor + b.minor, asset: a.asset };
};

export const sub = (a: Money, b: Money): Money => {
  if (!sameAsset(a.asset, b.asset)) throw new TypeError("asset mismatch");
  return { minor: nonNegative(a.minor - b.minor), asset: a.asset };
};

export const formatHbar = (m: Money): string => {
  if (m.asset !== "HBAR") throw new TypeError("formatHbar needs an HBAR amount");
  const whole = m.minor / TINYBARS_PER_HBAR;
  const frac = (m.minor % TINYBARS_PER_HBAR).toString().padStart(8, "0").replace(/0+$/, "");
  return frac === "" ? whole.toString() : `${whole}.${frac}`;
};
