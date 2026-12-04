import type { CSSProperties } from "react";
import { Sprite, type SpriteName } from "./art.tsx";

// Washed-up odds and ends that fill the gaps on the sand, each used once. Place is the share of the
// shore's width, then the distance below its top in rem, then the drawn width in rem and a tilt in
// degrees. Props with a phone place show on a narrow screen, drawn on a third row under the friends;
// the others wait for room.
type Place = readonly [x: number, y: number, w: number, tilt: number];

const PROPS: readonly { name: SpriteName; wide: Place; phone?: Place }[] = [
  { name: "beach-urchin", wide: [-0.13, 2.4, 2.6, 0] },
  { name: "beach-sanddollar", wide: [-0.07, 4.1, 2.5, 12] },
  { name: "beach-pebbles", wide: [0.15, 3.3, 2.9, 0], phone: [0.18, 6.6, 2, 0] },
  { name: "beach-seaweed", wide: [0.34, 0.5, 3.0, -6] },
  { name: "beach-footprints", wide: [0.62, 0.3, 4.4, -4], phone: [0.5, 6.6, 2.7, -4] },
  { name: "beach-cone", wide: [0.84, 0.5, 3.4, 8] },
  { name: "beach-castle", wide: [1.07, 2.6, 4.4, 0] },
  { name: "beach-driftwood", wide: [0.22, 6.4, 3.9, -3] },
  { name: "beach-bottle", wide: [0.4, 7.7, 3.0, 18] },
  { name: "beach-scallop", wide: [1.03, 5.8, 2.4, 10], phone: [0.83, 6.6, 1.8, 10] },
];

const place = (prefix: string, [x, y, w, tilt]: Place) => ({
  [`--${prefix}x`]: `${x * 100}%`,
  [`--${prefix}y`]: `${y}rem`,
  [`--${prefix}w`]: `${w}rem`,
  [`--${prefix}r`]: `${tilt}deg`,
});

export function BeachProps() {
  return (
    <div className="beach-props" aria-hidden="true">
      {PROPS.map(({ name, wide, phone }) => (
        <Sprite
          key={name}
          name={name}
          vw={Math.ceil(wide[2] * 1.2)}
          className={phone ? "beach beach-phone" : "beach"}
          style={{ ...place("", wide), ...(phone && place("m", phone)) } as CSSProperties}
        />
      ))}
    </div>
  );
}
