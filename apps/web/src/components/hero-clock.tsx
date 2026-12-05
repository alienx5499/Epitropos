"use client";

import { useEffect, useState } from "react";
import { windowPhase } from "../lib/refund-window.ts";
import { Hourglass } from "./hourglass.tsx";

// The hourglass on the weighing house. With a live promise it runs that promise's refund window
// in real time and turns itself over at the end. With none, or with reduced motion, it stands full.
export function HeroClock({
  windowSec,
  className = "hero-hg",
  mount = "posts",
  vw = 23,
}: {
  windowSec: number | null;
  className?: string;
  mount?: "stand" | "posts";
  vw?: number;
}) {
  const [phase, setPhase] = useState({ round: 0, left: 1, turning: false });
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!windowSec || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t0 = performance.now();
    const tick = () => setPhase(windowPhase(performance.now() - t0, windowSec));
    setLive(true);
    // A quarter second, so the turn starts and the sand settles within a moment of the right time.
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [windowSec]);
  return (
    // A new key each round: the glass lands, and the sand drops onto the neck of the upper bulb
    // as the upright full glass, with no fade and no turn back.
    <Hourglass
      key={phase.round}
      loop
      className={className}
      mount={mount}
      vw={vw}
      left={phase.left}
      running={live && !phase.turning}
      turning={phase.turning}
      tick
    />
  );
}
