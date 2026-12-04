export type Span = readonly [number, number];
export type Rand = () => number;

export const between = (r: Rand, [lo, hi]: Span) => lo + r() * (hi - lo);
