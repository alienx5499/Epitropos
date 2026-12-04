"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { type Cloud, makeCloud, nextGapMs, openingSky } from "../lib/cloud-sky.ts";
import { Sprite } from "./art.tsx";

// Clouds drift across the footer sky at random, never fewer than two and never more than four.
// Each cloud leaves when its drift ends and the planner decides when the next one comes.
export function FooterClouds() {
  const [sky, setSky] = useState<Cloud[]>([]);
  const [still, setStill] = useState(false);
  const nextId = useRef(100);

  useEffect(() => {
    setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    setSky(openingSky(Math.random));
  }, []);

  useEffect(() => {
    if (still) return;
    const gap = nextGapMs(sky.length, Math.random);
    if (gap === null) return;
    const t = setTimeout(() => {
      setSky((now) => {
        const c = makeCloud(nextId.current++, now, Math.random);
        return c ? [...now, c] : now;
      });
    }, gap);
    return () => clearTimeout(t);
  }, [sky.length, still]);

  const leave = (id: number) => setSky((now) => now.filter((c) => c.id !== id));

  return (
    <>
      {(still ? sky.slice(0, 2) : sky).map((c) => (
        <span
          key={c.id}
          className="cloud"
          data-still={still || undefined}
          onAnimationEnd={() => leave(c.id)}
          style={
            {
              "--cloud-w": `${c.widthVw}vw`,
              "--cloud-top": `${c.topPct}%`,
              "--cloud-opacity": c.opacity,
              "--cloud-duration": `${c.durationS}s`,
              "--cloud-delay": `${c.delayS}s`,
            } as CSSProperties
          }
        >
          <Sprite name={c.sprite} vw={35} />
        </span>
      ))}
    </>
  );
}
