import { Art, Sprite } from "./art.tsx";
import { Hourglass } from "./hourglass.tsx";

// One payment, told in the order it happens. The first four beats play inside the weighing
// house, the last two on its roof.
const BEATS: readonly { title: string; text: string }[] = [
  {
    title: "Paid into escrow",
    text: "The buyer agent pays over x402. In the same step Hedera is handed a scheduled refund that fires at expiry.",
  },
  {
    title: "Weighed against the promise",
    text: "Epitropos reads the seller's promise from its ENS name and checks the answer against it: the fields, how fresh, how fast.",
  },
  {
    title: "The verdict is written down",
    text: "Pass or fail, the verdict goes onto a Hedera topic. A final outcome can also get a receipt on Bitcoin Signet.",
  },
  {
    title: "Pass: the seller is paid",
    text: "The refund schedule is deleted, the seller gets the payment and a 2% fee is kept.",
  },
  {
    title: "Fail: nobody does anything",
    text: "No payout is sent. The payment stays in escrow while the sand runs.",
  },
  {
    title: "The refund fires by itself",
    text: "At expiry Hedera runs the scheduled transfer and the money goes home. No server sends it.",
  },
];

const PLATE_SIZES = "(max-width: 899px) 180vw, 100vw";

// With script and motion allowed, the scenes pin to the screen and scrolling plays them: every
// moving part is placed by CSS from the track's progress. Otherwise the six beats read as a
// plain list under the still picture.
export function PaymentStory() {
  return (
    <section id="how" className="story" aria-labelledby="how-title">
      <div className="story-head">
        <h2 id="how-title" data-reveal>
          How a payment moves
        </h2>
        <p data-reveal>
          One call, from the coin leaving the buyer to the money landing with the seller or coming
          home.
        </p>
      </div>
      <div className="story-track" data-scroll data-beats={BEATS.length}>
        <div className="story-pin">
          <div
            className="story-scenes"
            role="img"
            aria-label="Inside the weighing house a token drops into a strongbox, the steward weighs a crate on a hanging balance and stamps a scroll, and the token leaves for the seller's stall. On the roof the hourglass runs out, turns over, and the token rolls back along the causeway to the buyer's quay."
          >
            <div className="scene story-inside">
              <div className="scene-inner">
                <Art
                  name="check"
                  widths={[1280, 1920, 2560, 3840]}
                  ratio={[3840, 2160]}
                  sizes={PLATE_SIZES}
                  className="plate"
                />
                <span className="in-steward">
                  <Sprite name="steward-glass" vw={17} className="in-glass" />
                  <Sprite name="steward-stamp" vw={17} className="in-stamp" />
                </span>
                <Art
                  name="check"
                  widths={[1280, 1920, 2560, 3840]}
                  ratio={[3840, 2160]}
                  sizes={PLATE_SIZES}
                  className="in-table"
                />
                <Sprite name="page1" vw={9} className="in-sheet" />
                <Sprite name="mark" vw={4} className="in-mark" />
                <span className="in-scale">
                  <Sprite name="scale-tipped" vw={22} className="in-tipped" />
                  <Sprite name="scale-level" vw={22} className="in-level" />
                </span>
                <Sprite name="crate" vw={9} className="in-crate" />
                <Sprite name="token" vw={3} className="in-drop" />
                <Sprite name="token" vw={4} className="in-token" />
                <Sprite name="chip" vw={3} className="in-chip" />
              </div>
            </div>
            <div className="scene story-roof">
              <div className="scene-inner">
                <Art
                  name="roof"
                  widths={[1280, 1920, 2560, 3840]}
                  ratio={[3840, 2160]}
                  sizes={PLATE_SIZES}
                  className="plate"
                />
                <Hourglass className="roof-hg" mount="posts" vw={30} running />
                <Sprite name="token" vw={4} className="roof-token" />
              </div>
            </div>
          </div>
          <div className="story-caption">
            <span className="story-meter" aria-hidden="true" />
            {/* One beat shows at a time on the pinned stage, so the list is read out from the
                copy below, which is always whole. */}
            <ol className="story-beats" aria-hidden="true">
              {BEATS.map((b) => (
                <li key={b.title}>
                  <h3>{b.title}</h3>
                  <p>{b.text}</p>
                </li>
              ))}
            </ol>
            <ol className="visually-hidden">
              {BEATS.map((b) => (
                <li key={b.title}>
                  {b.title}. {b.text}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
      <figure className="story-still">
        <Art
          name="how-it-works"
          widths={[1200, 2400, 3600]}
          ratio={[2700, 900]}
          sizes="100vw"
          alt="Six small scenes: a buyer drops a token into a strongbox, the steward reads a banner, weighs a crate, the token reaches the stall, the hourglass turns and the token rolls back, a scroll gets a stamp."
        />
      </figure>
    </section>
  );
}
