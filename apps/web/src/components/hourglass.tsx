import type { CSSProperties } from "react";
import { Sprite } from "./art.tsx";

// The hourglass from the art set, in layers: a full glass, a drained glass shown through a
// clip that follows `left` (1 is full, 0 is run out), and the stand. The glass is its own layer
// so it can turn over. `mount="posts"` hides the stand where a picture already has its own posts.
// `tick` is for a clock whose `left` is set once a second, so the sand glides between readings.
export function Hourglass({
  left,
  vw,
  mount = "stand",
  running = false,
  turning = false,
  tick = false,
  loop = false,
  className,
}: {
  left?: number;
  vw: number;
  mount?: "stand" | "posts";
  running?: boolean;
  turning?: boolean;
  tick?: boolean;
  // A glass that turns over and starts again; it must not fade in on each new round.
  loop?: boolean;
  className?: string;
}) {
  const style = left === undefined ? undefined : ({ "--left": left } as CSSProperties);
  return (
    <span
      className={`hg${className ? ` ${className}` : ""}`}
      data-mount={mount}
      data-running={running || undefined}
      data-turning={turning || undefined}
      data-tick={tick || undefined}
      data-loop={loop || undefined}
      style={style}
      aria-hidden="true"
    >
      <span className="hg-glass">
        <span className="hg-front">
          <Sprite name="hg-full" vw={vw} />
          <Sprite name="hg-empty" vw={vw} className="hg-drained" />
          <svg
            className="hg-stream"
            viewBox="0 0 4 100"
            preserveAspectRatio="none"
            focusable="false"
            aria-hidden="true"
          >
            <line x1="2" y1="0" x2="2" y2="100" />
          </svg>
        </span>
        {/* The back face is the full glass, so a turn lands on it upright, never mirrored. */}
        {loop ? (
          <span className="hg-back">
            <Sprite name="hg-full" vw={vw} />
          </span>
        ) : null}
      </span>
      <Sprite name="hg-posts" vw={vw} className="hg-posts" />
    </span>
  );
}
