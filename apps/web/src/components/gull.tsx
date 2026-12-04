"use client";

import { useEffect, useRef, useState } from "react";
import { Sprite } from "./art.tsx";

// One gull crosses the sky now and then, right to left with the wind. It waits, flies once
// (the flap and bob are CSS), goes off screen and waits again. Never two at a time.
const FIRST_MS = [5000, 12000] as const;
const GAP_MS = [20000, 40000] as const;

export function Gull() {
  const [flying, setFlying] = useState(false);
  const flown = useRef(false);
  useEffect(() => {
    if (flying || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [lo, hi] = flown.current ? GAP_MS : FIRST_MS;
    const t = setTimeout(() => setFlying(true), lo + Math.random() * (hi - lo));
    return () => clearTimeout(t);
  }, [flying]);
  return (
    <span
      className="gull"
      data-flying={flying || undefined}
      onAnimationEnd={(e) => {
        if (e.animationName !== "footer-gull-cross") return;
        flown.current = true;
        setFlying(false);
      }}
    >
      <span className="gull-bob">
        <Sprite name="gull-up" vw={12} className="gull-up" />
        <Sprite name="gull-down" vw={12} className="gull-down" />
      </span>
    </span>
  );
}
