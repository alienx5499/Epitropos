export type Asset = "HBAR" | { readonly hts: string; readonly decimals: 6 };
export type Money = { readonly minor: bigint; readonly asset: Asset };

// "HBAR" or the token id: how an asset is stored, compared and shown.
export const assetLabel = (a: Asset): string => (a === "HBAR" ? "HBAR" : a.hts);
// Every HTS token Epitropos accepts is a 6-decimal stablecoin.
export const htsAsset = (token: string): Asset => ({ hts: token, decimals: 6 });
export const assetFromLabel = (label: string): Asset =>
  label === "HBAR" ? "HBAR" : htsAsset(label);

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
  asset: htsAsset(token),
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

// Exact, with a sign: net and costs can be negative, which tinybar() refuses.
export const formatSignedHbar = (minor: bigint): string =>
  `${minor < 0n ? "-" : ""}${formatHbar(tinybar(minor < 0n ? -minor : minor))}`;

// Rounded to a fixed number of places (half away from zero), so figures side by side line up.
export const formatHbarRounded = (minor: bigint, places = 4): string => {
  const step = 10n ** BigInt(8 - places);
  const abs = minor < 0n ? -minor : minor;
  const rounded = (abs + step / 2n) / step;
  const unit = 10n ** BigInt(places);
  const text = `${rounded / unit}.${(rounded % unit).toString().padStart(places, "0")}`;
  return minor < 0n && rounded !== 0n ? `-${text}` : text;
};

// USD per HBAR to six places, from the integer ratio the mirror node publishes.
export const formatUsdPerHbar = (cents: bigint, hbars: bigint): string => {
  const micros = (cents * 10_000n) / hbars;
  return `${micros / 1_000_000n}.${(micros % 1_000_000n).toString().padStart(6, "0")}`;
};

// Dollars and cents for a tinybar amount, which may be negative when it is a net result.
export const usdOfTinybars = (tinybars: bigint, cents: bigint, hbars: bigint): string => {
  const sign = tinybars < 0n ? "-" : "";
  const abs = tinybars < 0n ? -tinybars : tinybars;
  const totalCents = (abs * cents) / (hbars * TINYBARS_PER_HBAR);
  return `${sign}${totalCents / 100n}.${(totalCents % 100n).toString().padStart(2, "0")}`;
};
