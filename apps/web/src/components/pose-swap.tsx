import { Art } from "./art.tsx";

// Two drawings on one shared canvas, lined up so swapping them reads as the creature changing
// pose. `on` shows the second drawing. Sizing and the swap itself live in `.crab` in pieces.css.
export function PoseSwap({
  names,
  size,
  widths,
  sizes,
  on,
  className,
}: {
  names: readonly [string, string];
  size: readonly [number, number];
  widths: readonly number[];
  sizes: string;
  on: boolean;
  className?: string;
}) {
  return (
    <span
      className={className ? `crab ${className}` : "crab"}
      data-down={on || undefined}
      style={{ aspectRatio: `${size[0]} / ${size[1]}` }}
    >
      <Art name={names[0]} widths={widths} ratio={size} sizes={sizes} className="crab-peek" />
      <Art name={names[1]} widths={widths} ratio={size} sizes={sizes} className="crab-hide" />
    </span>
  );
}
