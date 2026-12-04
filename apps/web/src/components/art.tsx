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
  "buyer-ask": [940, 1520, [200, 400]],
  "buyer-down": [940, 1520, [200, 400]],
  "steward-scale": [1040, 1520, [100, 200]],
  "steward-glass": [1040, 1520, [320, 640]],
  "steward-stamp": [1040, 1520, [320, 640]],
  token: [500, 500, [80, 160]],
  "token-edge": [172, 482, [48, 96]],
  chip: [256, 142, [64, 128]],
  jar: [908, 838, [240, 480]],
  banner1: [1502, 1306, [240, 480, 960, 1600]],
  banner2: [1502, 1306, [240, 480, 960, 1600]],
  banner3: [1502, 1306, [240, 480, 960, 1600]],
  "scale-level": [1288, 1100, [420, 840]],
  "scale-tipped": [1288, 1100, [420, 840]],
  crate: [880, 812, [180, 360]],
  scroll: [1094, 780, [300, 600]],
  mark: [522, 520, [96, 192]],
  sand: [3821, 472, [1280, 2560]],
  "cloud-b": [3779, 438, [1280, 2560]],
  page1: [2033, 1153, [120, 240]],
  page2: [2089, 979, [120, 240]],
  page3: [1862, 1213, [120, 240]],
} as const;

export type SpriteName = keyof typeof SPRITES;

// `vw` is how wide the sprite is drawn, as a share of the viewport, so the browser picks a file.
export function Sprite({
  name,
  vw,
  className,
  priority,
}: {
  name: SpriteName;
  vw: number;
  className?: string;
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
      priority={priority}
    />
  );
}
