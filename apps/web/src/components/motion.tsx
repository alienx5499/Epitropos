"use client";

import { useEffect } from "react";
import { beatAt, trackProgress } from "../lib/track-progress.ts";

// One observer for the page. Elements marked data-reveal (text that rises in) or data-play (a
// picture with a one-time move) get data-seen the first time they come into view, and a
// [data-scroll] track gets --p (its scroll progress) and data-beat. All the movement itself is
// CSS. Without script, or with reduced motion, the page stays as written.
export function Motion() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = document.documentElement;
    root.classList.add("motion");

    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          (e.target as HTMLElement).dataset.seen = "";
          seen.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    for (const el of document.querySelectorAll("[data-reveal], [data-play]")) seen.observe(el);

    const tracks = [...document.querySelectorAll<HTMLElement>("[data-scroll]")];
    let frame = 0;
    const measure = () => {
      frame = 0;
      for (const t of tracks) {
        const r = t.getBoundingClientRect();
        const p = trackProgress(r.top, r.height, window.innerHeight);
        t.style.setProperty("--p", p.toFixed(4));
        t.dataset.beat = String(beatAt(p, Number(t.dataset.beats ?? 1)));
      }
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      root.classList.remove("motion");
    };
  }, []);
  return null;
}
