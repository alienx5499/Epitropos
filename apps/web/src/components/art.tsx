import type { CSSProperties } from "react";

// Pre-sized AVIF and WebP files in public/art, so pictures need no image server at runtime.
// Plates are whole pictures. Sprites are transparent cut-outs laid over a plate and moved in CSS.
type ArtProps = {
  name: string;
  widths: readonly number[];
  ratio: readonly [number, number];
  sizes: string;
  // Sprites inside a scene are decorative: the scene carries the one description.
  alt?: string;
  className?: string;
  style?: CSSProperties;
  priority?: boolean;
};

export function Art({
  name,
  widths,
  ratio,
  sizes,
  alt = "",
  className,
  style,
  priority,
}: ArtProps) {
  const set = (ext: string) => widths.map((w) => `/art/${name}-${w}.${ext} ${w}w`).join(", ");
  const fallback = widths[0] ?? 1200;
  return (
    <picture className={className} style={style}>
      <source type="image/avif" srcSet={set("avif")} sizes={sizes} />
      <source type="image/webp" srcSet={set("webp")} sizes={sizes} />
      <img
        src={`/art/${name}-${fallback}.webp`}
        width={ratio[0]}
        height={ratio[1]}
        alt={alt}
        sizes={sizes}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
      />
    </picture>
  );
}

// The cut-outs, with the pixel size of each drawing and the widths exported for it.
const SPRITES = {
  "hg-full": [1202, 1296, [240, 480, 960]],
  "hg-empty": [1202, 1296, [240, 480, 960]],
  "hg-posts": [1202, 1296, [240, 480, 960]],
  "buyer-walk1": [940, 1520, [120, 240]],
  "buyer-walk2": [940, 1520, [120, 240]],
  "buyer-walk3": [940, 1520, [120, 240]],
  "buyer-walk4": [940, 1520, [120, 240]],
  "buyer-token": [940, 1520, [120, 240]],
  "steward-scale": [1040, 1520, [100, 200]],
  jar: [908, 838, [240, 480]],
  banner1: [1502, 1306, [240, 480, 960, 1600]],
  banner2: [1502, 1306, [240, 480, 960, 1600]],
  banner3: [1502, 1306, [240, 480, 960, 1600]],
  scroll: [1094, 780, [300, 600]],
  sand: [3821, 472, [1280, 2560]],
  "cloud-b": [3779, 438, [1280, 2560]],
  "cloud-a1": [415, 262, [300, 600]],
  "cloud-a2": [416, 118, [300, 600]],
  "cloud-a3": [436, 220, [300, 600]],
  "cloud-a4": [392, 226, [300, 600]],
  "cloud-a5": [376, 153, [300, 600]],
  "cloud-a6": [371, 126, [300, 600]],
  "cloud-a7": [279, 81, [300, 600]],
  "cloud-a8": [334, 45, [300, 600]],
  "cloud-b1": [415, 288, [300, 600]],
  "cloud-b2": [412, 104, [300, 600]],
  "cloud-b3": [443, 222, [300, 600]],
  "cloud-b4": [362, 234, [300, 600]],
  "cloud-b5": [373, 149, [300, 600]],
  "cloud-b6": [370, 113, [300, 600]],
  "cloud-b7": [287, 77, [300, 600]],
  "cloud-b8": [368, 46, [300, 600]],
  "sun-a": [284, 282, [150, 300]],
  "sun-b": [284, 282, [150, 300]],
  "gull-up": [359, 221, [180, 360]],
  "gull-down": [359, 221, [180, 360]],
  "beach-scallop": [323, 245, [64, 128]],
  "beach-cone": [321, 204, [64, 128]],
  "beach-pebbles": [309, 193, [64, 128]],
  "beach-driftwood": [345, 180, [64, 128]],
  "beach-seaweed": [345, 221, [64, 128]],
  "beach-bottle": [298, 264, [64, 128]],
  "beach-sanddollar": [297, 253, [64, 128]],
  "beach-footprints": [350, 241, [64, 128]],
  "beach-castle": [375, 290, [64, 128]],
  "beach-urchin": [306, 227, [64, 128]],
  page1: [2033, 1153, [120, 240]],
  page2: [2089, 979, [120, 240]],
  page3: [1862, 1213, [120, 240]],
} as const;

export type SpriteName = keyof typeof SPRITES;

// Width over height of a cut-out, for CSS that must keep it inside a box.
export const spriteRatio = (name: SpriteName) => SPRITES[name][0] / SPRITES[name][1];

// `vw` is how wide the sprite is drawn, as a share of the viewport, so the browser picks a file.
export function Sprite({
  name,
  vw,
  className,
  style,
  priority,
}: {
  name: SpriteName;
  vw: number;
  className?: string;
  style?: CSSProperties;
  priority?: boolean;
}) {
  const [w, h, widths] = SPRITES[name];
  return (
    <Art
      name={name}
      widths={widths}
      ratio={[w, h]}
      sizes={`${vw}vw`}
      className={className}
      style={style}
      priority={priority}
    />
  );
}
