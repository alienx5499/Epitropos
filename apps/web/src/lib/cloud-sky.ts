// The footer sky's clouds: random within limits, so the sky is never empty and never overcast.
export type CloudSprite = "sand" | "cloud-b";
export type Cloud = {
  readonly id: number;
  readonly sprite: CloudSprite;
  readonly band: number;
  readonly widthVw: number;
  readonly topPct: number;
  readonly durationS: number;
  readonly opacity: number;
  // Negative start, in seconds, so a cloud can already be partway across when the page opens.
  readonly delayS: number;
};

export const SKY = {
  min: 2,
  max: 4,
  // Four height bands; two clouds never share one, so they never stack on top of each other.
  bands: [6, 22, 38, 54],
  jitterPct: 6,
  widthVw: [18, 32],
  durationS: [75, 135],
  opacity: [0.5, 0.95],
  gapMs: [9000, 26000],
} as const;

type Rand = () => number;
const between = (r: Rand, [lo, hi]: readonly [number, number]) => lo + r() * (hi - lo);

const freeBand = (taken: readonly number[], r: Rand): number | null => {
  const free = SKY.bands.map((_, i) => i).filter((i) => !taken.includes(i));
  return free.length === 0 ? null : (free[Math.floor(r() * free.length)] ?? null);
};

// A new cloud in a band nobody else is using; null when the sky already holds the most it may.
export const makeCloud = (
  id: number,
  sky: readonly Cloud[],
  r: Rand,
  progress = 0,
): Cloud | null => {
  if (sky.length >= SKY.max) return null;
  const band = freeBand(
    sky.map((c) => c.band),
    r,
  );
  if (band === null) return null;
  const durationS = between(r, SKY.durationS);
  return {
    id,
    sprite: r() < 0.5 ? "sand" : "cloud-b",
    band,
    widthVw: between(r, SKY.widthVw),
    topPct: (SKY.bands[band] ?? 0) + (r() - 0.5) * SKY.jitterPct,
    durationS,
    opacity: between(r, SKY.opacity),
    delayS: -progress * durationS,
  };
};

// The opening sky: three clouds already spread across it, so it is never empty on load.
export const openingSky = (r: Rand): Cloud[] => {
  const sky: Cloud[] = [];
  for (const [i, progress] of [0.18, 0.5, 0.8].entries()) {
    const c = makeCloud(i, sky, r, progress);
    if (c) sky.push(c);
  }
  return sky;
};

// How long to wait before the next cloud: at once below the minimum, never at the maximum.
export const nextGapMs = (count: number, r: Rand): number | null =>
  count < SKY.min ? 0 : count >= SKY.max ? null : between(r, SKY.gapMs);
