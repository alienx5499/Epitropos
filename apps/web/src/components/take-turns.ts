import { useEffect, useState } from "react";

export type Range = readonly [number, number];

export type Turns<Id> = {
  first: Range;
  rest: Range;
  hold: (id: Id) => Range;
  // Chance that a creature repeats its pose once more straight away, like a blink.
  again?: number;
};

type Schedule = (fn: () => void, ms: number) => () => void;

const between = ([lo, hi]: Range, random: () => number) => lo + random() * (hi - lo);

// Creatures take turns: each one rests a while, then holds its second pose, and never more than one
// is in that pose at any moment. Returns the function that stops everything.
export function startTurns<Id>(
  ids: readonly Id[],
  turns: Turns<Id>,
  onChange: (id: Id, on: boolean) => void,
  schedule: Schedule,
  random: () => number = Math.random,
): () => void {
  const cancels = new Set<() => void>();
  let busy = false;
  const later = (fn: () => void, ms: number) => {
    const cancel = schedule(() => {
      cancels.delete(cancel);
      fn();
    }, ms);
    cancels.add(cancel);
  };
  const turn = (id: Id, left: number) => {
    busy = true;
    onChange(id, true);
    later(
      () => {
        onChange(id, false);
        if (left > 1) later(() => turn(id, left - 1), 450);
        else {
          busy = false;
          later(() => wake(id), between(turns.rest, random));
        }
      },
      between(turns.hold(id), random),
    );
  };
  const wake = (id: Id) => {
    if (busy) later(() => wake(id), between([1500, 4000], random));
    else turn(id, random() < (turns.again ?? 0) ? 2 : 1);
  };
  for (const id of ids) later(() => wake(id), between(turns.first, random));
  return () => {
    for (const cancel of cancels) cancel();
  };
}

// The ids currently in their second pose. Readers who ask for reduced motion never see one.
export function useTurns<Id extends string | number>(
  ids: readonly Id[],
  turns: Turns<Id>,
): ReadonlySet<Id> {
  const [on, setOn] = useState<ReadonlySet<Id>>(new Set());
  const key = JSON.stringify(ids);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `turns` is a module constant and `ids` is keyed by `key`
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    return startTurns(
      JSON.parse(key) as Id[],
      turns,
      (id, isOn) =>
        setOn((s) => {
          const next = new Set(s);
          if (isOn) next.add(id);
          else next.delete(id);
          return next;
        }),
      (fn, ms) => {
        const t = setTimeout(fn, ms);
        return () => clearTimeout(t);
      },
    );
  }, [key]);
  return on;
}
