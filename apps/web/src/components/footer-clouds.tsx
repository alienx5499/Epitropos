"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { type Cloud, makeCloud, nextGapMs, openingSky } from "../lib/cloud-sky.ts";
import { Sprite, spriteRatio } from "./art.tsx";

// Clouds drift across the footer sky at random in three depths, always four to six on screen.
// Each cloud leaves when its drift ends and the planner decides when the next one comes.
export function FooterClouds() {
  const [sky, setSky] = useState<Cloud[]>([]);
  const [still, setStill] = useState(false);
  const nextId = useRef(100);
  const lastSprite = useRef<Cloud["sprite"] | undefined>(undefined);

  useEffect(() => {
    setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const opening = openingSky(Math.random);
    lastSprite.current = opening.at(-1)?.sprite;
    setSky(opening);
  }, []);

  // Depends on the sky itself, not its size, so a refused cloud is tried again after the next gap.
  useEffect(() => {
    if (still) return;
    const gap = nextGapMs(sky.length, Math.random);
    if (gap === null) return;
    const t = setTimeout(() => {
      setSky((now) => {
        const c = makeCloud(nextId.current++, now, Math.random, 0, lastSprite.current);
        if (!c) return [...now];
        lastSprite.current = c.sprite;
        return [...now, c];
      });
    }, gap);
    return () => clearTimeout(t);
  }, [sky, still]);

  const leave = (id: number) => setSky((now) => now.filter((c) => c.id !== id));

  return (
    <>
      {(still ? sky.slice(0, 3) : sky).map((c) => (
        <span
          key={c.id}
          className="cloud"
          data-layer={c.layer}
          data-still={still || undefined}
          onAnimationEnd={() => leave(c.id)}
          style={
            {
              "--cloud-w": `${c.widthVw}vw`,
              "--cloud-top": `${c.topPct}%`,
              "--cloud-room": (100 - Math.max(c.topPct, 0)) / 100,
              "--cloud-ratio": spriteRatio(c.sprite),
              "--cloud-opacity": c.opacity,
              "--cloud-duration": `${c.durationS}s`,
              "--cloud-delay": `${c.delayS}s`,
            } as CSSProperties
          }
        >
          <Sprite name={c.sprite} vw={c.widthVw} />
        </span>
      ))}
    </>
  );
}
