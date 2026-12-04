"use client";

import { useEffect, useState } from "react";
import { windowPhase } from "../lib/refund-window.ts";
import { Hourglass } from "./hourglass.tsx";

// The hourglass on the weighing house. With a live promise it runs that promise's refund window
// in real time and turns itself over at the end. With none, or with reduced motion, it stands full.
export function HeroClock({ windowSec }: { windowSec: number | null }) {
  const [phase, setPhase] = useState({ round: 0, left: 1, turning: false });
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!windowSec || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t0 = performance.now();
    const tick = () => setPhase(windowPhase(performance.now() - t0, windowSec));
    setLive(true);
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [windowSec]);
  return (
    // A new key each round, so the refilled glass appears whole instead of sliding back up.
    <Hourglass
      key={phase.round}
      className="hero-hg"
      mount="posts"
      vw={23}
      left={phase.left}
      running={live && !phase.turning}
      turning={phase.turning}
      tick
    />
  );
}
