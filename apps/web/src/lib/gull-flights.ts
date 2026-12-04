// The footer sky's gulls: up to six on screen, mostly small flocks of two to four in a loose V, now and then one alone.
// Depth is one number: a far gull is small, high and slow, a near one big, low and quick.
export type FlockBird = {
  // Where the bird sits behind the leader, in bird widths (positive x is behind, the wind comes from there).
  readonly dx: number;
  readonly dy: number;
  // Negative delay in seconds, so birds in one flock do not flap or bob in step.
  readonly phaseS: number;
};
export type Flight = {
  readonly id: number;
  readonly depth: number;
  readonly widthRem: number;
  readonly topPct: number;
  readonly durationS: number;
  readonly birds: readonly FlockBird[];
};

type Span = readonly [number, number];
export const GULLS = {
  max: 6,
  firstMs: [800, 2500],
  gapMs: [3000, 8000],
  flockChance: 0.65,
  widthRem: [2, 3.75],
  topPct: [4, 38],
  durationS: [14, 28],
} as const satisfies {
  max: number;
  firstMs: Span;
  gapMs: Span;
  flockChance: number;
  widthRem: Span;
  topPct: Span;
  durationS: Span;
};

type Rand = () => number;
const between = (r: Rand, [lo, hi]: Span) => lo + r() * (hi - lo);
const lerp = ([lo, hi]: Span, t: number) => lo + t * (hi - lo);

export const birdsOnScreen = (flights: readonly Flight[]) =>
  flights.reduce((sum, f) => sum + f.birds.length, 0);

// The leader flies at the front; followers trail behind it, one above and one below the line.
const flockOf = (size: number, r: Rand): FlockBird[] =>
  Array.from({ length: size }, (_, i) => {
    if (i === 0) return { dx: 0, dy: 0, phaseS: -r() };
    const side = i % 2 === 1 ? -1 : 1;
    return {
      dx: 0.9 + 0.15 * Math.floor((i - 1) / 2) + r() * 0.3,
      dy: side * (0.35 + r() * 0.2),
      phaseS: -r() * 2,
    };
  });

// The next flight, or null when the sky is full. A flock takes two to four, as room allows.
export const planFlight = (id: number, flights: readonly Flight[], r: Rand): Flight | null => {
  const room = GULLS.max - birdsOnScreen(flights);
  if (room < 1) return null;
  const size = room >= 2 && r() < GULLS.flockChance ? Math.min(room, 2 + Math.floor(r() * 3)) : 1;
  const depth = r();
  return {
    id,
    depth,
    widthRem: lerp(GULLS.widthRem, 1 - depth),
    topPct: lerp(GULLS.topPct, 1 - depth) + (r() - 0.5) * 6,
    durationS: lerp(GULLS.durationS, depth) * (0.9 + r() * 0.2),
    birds: flockOf(size, r),
  };
};

export const nextGapMs = (first: boolean, r: Rand) =>
  between(r, first ? GULLS.firstMs : GULLS.gapMs);
