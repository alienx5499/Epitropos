// The footer sky's clouds: random within limits, so the sky is never empty and never overcast.
// Three depths: far wisps are small, faint and slow; near heaps are big, solid and fast.
export type CloudLayer = "far" | "middle" | "near";
export type CloudSprite = "sand" | "cloud-b" | `cloud-${"a" | "b"}${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
export type Cloud = {
  readonly id: number;
  readonly layer: CloudLayer;
  readonly sprite: CloudSprite;
  readonly band: number;
  readonly widthVw: number;
  readonly topPct: number;
  readonly durationS: number;
  readonly opacity: number;
  // Negative start, in seconds, so a cloud can already be partway across when the page opens.
  readonly delayS: number;
};

type Span = readonly [number, number];
type LayerRule = {
  readonly sprites: readonly CloudSprite[];
  readonly widthVw: Span;
  readonly opacity: Span;
  readonly durationS: Span;
  // Top edge of each height band, in percent of the sky. A layer never uses a band twice at once.
  readonly bands: readonly number[];
  readonly weight: number;
};

export const SKY = {
  min: 4,
  max: 6,
  jitterPct: 4,
  gapMs: [9000, 26000],
  // The near heaps together never cover more than about half the sky width.
  nearWidthVw: 50,
  // Drawn far to near: later layers sit in front of earlier ones.
  order: ["far", "middle", "near"],
  layers: {
    far: {
      sprites: ["cloud-a7", "cloud-a8", "cloud-b7", "cloud-b8"],
      widthVw: [8, 14],
      opacity: [0.35, 0.55],
      durationS: [140, 200],
      bands: [2, 16],
      weight: 0.25,
    },
    middle: {
      sprites: ["cloud-a5", "cloud-a6", "cloud-b5", "cloud-b6", "sand", "cloud-b"],
      widthVw: [14, 24],
      opacity: [0.6, 0.8],
      durationS: [95, 140],
      bands: [12, 28, 44],
      weight: 0.4,
    },
    near: {
      sprites: [
        "cloud-a1",
        "cloud-a2",
        "cloud-a3",
        "cloud-a4",
        "cloud-b1",
        "cloud-b2",
        "cloud-b3",
        "cloud-b4",
      ],
      widthVw: [20, 32],
      opacity: [0.85, 1],
      durationS: [70, 100],
      bands: [34, 50],
      weight: 0.35,
    },
  },
} as const satisfies {
  min: number;
  max: number;
  jitterPct: number;
  gapMs: Span;
  nearWidthVw: number;
  order: readonly CloudLayer[];
  layers: Record<CloudLayer, LayerRule>;
};

type Rand = () => number;
const between = (r: Rand, [lo, hi]: Span) => lo + r() * (hi - lo);
const pick = <T>(r: Rand, items: readonly T[]): T | undefined =>
  items[Math.floor(r() * items.length)];

const nearWidthLeft = (sky: readonly Cloud[]) =>
  SKY.nearWidthVw - sky.filter((c) => c.layer === "near").reduce((sum, c) => sum + c.widthVw, 0);

// The widest a new cloud may be in this layer right now; null when the layer has no room for one.
const widthRange = (layer: CloudLayer, sky: readonly Cloud[]): Span | null => {
  const [lo, hi] = SKY.layers[layer].widthVw;
  if (layer !== "near") return [lo, hi];
  const left = nearWidthLeft(sky);
  return left < lo ? null : [lo, Math.min(hi, left)];
};

const freeBands = (layer: CloudLayer, sky: readonly Cloud[]) =>
  SKY.layers[layer].bands
    .map((_, i) => i)
    .filter((i) => !sky.some((c) => c.layer === layer && c.band === i));

// A new cloud in a free band of a layer that still has room; null when the sky holds the most it
// may. `last` is the shape drawn just before, which is never drawn twice in a row.
export const makeCloud = (
  id: number,
  sky: readonly Cloud[],
  r: Rand,
  progress = 0,
  last?: CloudSprite,
): Cloud | null => {
  if (sky.length >= SKY.max) return null;
  const open = SKY.order.filter((l) => freeBands(l, sky).length > 0 && widthRange(l, sky));
  const total = open.reduce((sum, l) => sum + SKY.layers[l].weight, 0);
  const roll = r() * total;
  let upTo = 0;
  const layer =
    open.find((l) => {
      upTo += SKY.layers[l].weight;
      return roll < upTo;
    }) ?? open.at(-1);
  if (!layer) return null;
  const rule = SKY.layers[layer];
  const range = widthRange(layer, sky);
  const band = pick(r, freeBands(layer, sky));
  const sprite = pick(
    r,
    rule.sprites.filter((s) => s !== last),
  );
  if (!range || band === undefined || !sprite) return null;
  const durationS = between(r, rule.durationS);
  return {
    id,
    layer,
    sprite,
    band,
    widthVw: between(r, range),
    topPct: (rule.bands[band] ?? 0) + (r() - 0.5) * SKY.jitterPct,
    durationS,
    opacity: between(r, rule.opacity),
    delayS: -progress * durationS,
  };
};

// The opening sky: four or five clouds already spread across it, so it is never empty on load.
export const openingSky = (r: Rand): Cloud[] => {
  const spread = [0.08, 0.28, 0.48, 0.68, 0.86];
  const count = r() < 0.5 ? 4 : 5;
  const sky: Cloud[] = [];
  for (const progress of spread.slice(0, count)) {
    const c = makeCloud(sky.length, sky, r, progress, sky.at(-1)?.sprite);
    if (c) sky.push(c);
  }
  return sky;
};

// How long to wait before the next cloud: at once below the minimum, never at the maximum.
export const nextGapMs = (count: number, r: Rand): number | null =>
  count < SKY.min ? 0 : count >= SKY.max ? null : between(r, SKY.gapMs);
