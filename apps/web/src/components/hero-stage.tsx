import { Art, Sprite } from "./art.tsx";
import { HeroClock } from "./hero-clock.tsx";

// The opening picture, built from its parts: the empty causeway plate, then the hourglass, the
// steward, the seller's banner and the buyer as separate cut-outs that move on their own.
export function HeroStage({ windowSec }: { windowSec: number | null }) {
  return (
    <div
      className="scene hero-scene"
      role="img"
      aria-label="A stone weighing house on a causeway across a tidal flat. A tall hourglass with rose sand stands on its roof, a hooded steward holds a balance in the arch, and a small buyer walks toward it holding a token."
    >
      <div className="scene-inner">
        <Art
          name="stage"
          widths={[1280, 1920, 2560, 3840]}
          ratio={[3840, 2160]}
          sizes="(max-width: 899px) 240vw, 100vw"
          className="plate"
          priority
        />
        <HeroClock windowSec={windowSec} />
        <Sprite name="steward-scale" vw={6} className="hero-steward" priority />
        <span className="hero-banner frames">
          <Sprite name="banner1" vw={11} />
          <Sprite name="banner2" vw={11} />
          <Sprite name="banner3" vw={11} />
        </span>
        <span className="hero-buyer">
          <span className="hero-walk">
            <Sprite name="buyer-walk1" vw={7} />
            <Sprite name="buyer-walk2" vw={7} />
            <Sprite name="buyer-walk3" vw={7} />
            <Sprite name="buyer-walk4" vw={7} />
          </span>
          <Sprite name="buyer-token" vw={7} className="hero-rest" />
        </span>
      </div>
    </div>
  );
}
