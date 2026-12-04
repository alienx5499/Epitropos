"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { type Flight, nextGapMs, planFlight } from "../lib/gull-flights.ts";
import { Sprite } from "./art.tsx";

// Gulls cross the sky right to left with the wind, up to six at a time, mostly in small
// flocks. The planner picks height, size and speed; the flap and bob are CSS. A flight leaves when
// its crossing ends. A full sky is tried again after the next gap.
export function Gulls() {
  const [flights, setFlights] = useState<Flight[]>([]);
  const [still, setStill] = useState(true);
  const nextId = useRef(0);
  const flown = useRef(false);

  useEffect(() => setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a refused flight is tried again after the next gap, so this reruns on every change of the sky
  useEffect(() => {
    if (still) return;
    const t = setTimeout(
      () => {
        flown.current = true;
        setFlights((now) => {
          const f = planFlight(nextId.current++, now, Math.random);
          return f ? [...now, f] : [...now];
        });
      },
      nextGapMs(!flown.current, Math.random),
    );
    return () => clearTimeout(t);
  }, [flights, still]);

  if (still) return null;
  return (
    <>
      {flights.map((f) => (
        <span
          key={f.id}
          className="gull"
          onAnimationEnd={(e) => {
            if (e.animationName === "footer-gull-cross")
              setFlights((now) => now.filter((x) => x.id !== f.id));
          }}
          style={
            {
              "--gull-w": `${f.widthRem}rem`,
              "--gull-top": `${f.topPct}%`,
              "--gull-duration": `${f.durationS}s`,
            } as CSSProperties
          }
        >
          {f.birds.map((b, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a flock never reorders
              key={i}
              className="gull-bird"
              style={
                {
                  "--gull-dx": `${b.dx * 100}%`,
                  "--gull-dy": `${b.dy * 100}%`,
                  "--gull-phase": `${b.phaseS}s`,
                } as CSSProperties
              }
            >
              <span className="gull-bob">
                <Sprite name="gull-up" vw={12} className="gull-up" />
                <Sprite name="gull-down" vw={12} className="gull-down" />
              </span>
            </span>
          ))}
        </span>
      ))}
    </>
  );
}
