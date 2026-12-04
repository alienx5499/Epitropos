"use client";

import { useEffect, useState } from "react";
import { Art } from "./art.tsx";

// Five hermit crabs. Each pair of files shares one canvas, lined up on the shell, so swapping the
// peeking drawing for the empty shell reads as the crab ducking in. The fifth holds the coin.
const CRABS = {
  1: [298, 265, [119, 238]],
  2: [293, 256, [117, 234]],
  3: [277, 334, [111, 222]],
  4: [305, 239, [122, 244]],
  5: [334, 263, [134, 267]],
} as const;

export type CrabId = keyof typeof CRABS;

// Long rests, short ducks, and never more than one crab in its shell at a time.
const REST_MS: [number, number] = [8000, 22000];
const DUCK_MS: [number, number] = [700, 1800];
const between = ([lo, hi]: [number, number]) => lo + Math.random() * (hi - lo);

function useDucking(ids: readonly CrabId[]): ReadonlySet<CrabId> {
  const [down, setDown] = useState<ReadonlySet<CrabId>>(new Set());
  const key = ids.join(",");
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const list = key.split(",").map(Number) as CrabId[];
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let busy = false;
    const later = (fn: () => void, ms: number) => {
      const t = setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
    };
    const toggle = (id: CrabId, on: boolean) =>
      setDown((s) => {
        const next = new Set(s);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      });
    // One or two ducks in a row, like a blink, then a long rest.
    const duck = (id: CrabId, left: number) => {
      busy = true;
      toggle(id, true);
      later(() => {
        toggle(id, false);
        if (left > 1) later(() => duck(id, left - 1), 450);
        else {
          busy = false;
          later(() => wake(id), between(REST_MS));
        }
      }, between(DUCK_MS));
    };
    const wake = (id: CrabId) => {
      if (busy) later(() => wake(id), between([1500, 4000]));
      else duck(id, Math.random() < 0.3 ? 2 : 1);
    };
    for (const id of list) later(() => wake(id), between([2000, 20000]));
    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [key]);
  return down;
}

function Crab({ id, down, sizes }: { id: CrabId; down: boolean; sizes: string }) {
  const [w, h, widths] = CRABS[id];
  return (
    <span className="crab" data-down={down || undefined} style={{ aspectRatio: `${w} / ${h}` }}>
      <Art
        name={`crab${id}-peek`}
        widths={widths}
        ratio={[w, h]}
        sizes={sizes}
        className="crab-peek"
      />
      <Art
        name={`crab${id}-hide`}
        widths={widths}
        ratio={[w, h]}
        sizes={sizes}
        className="crab-hide"
      />
    </span>
  );
}

// A row of crabs, each ducking on its own clock. Decorative only.
export function Crabs({
  ids,
  sizes,
  className,
}: {
  ids: readonly CrabId[];
  sizes: string;
  className?: string;
}) {
  const down = useDucking(ids);
  return (
    <div className={className} aria-hidden="true">
      {ids.map((id) => (
        <Crab key={id} id={id} down={down.has(id)} sizes={sizes} />
      ))}
    </div>
  );
}
