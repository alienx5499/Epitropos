import type { LivePromise } from "../server/read-promise.ts";
import { LocalTime } from "./local-time.tsx";

const PrunedStamp = () => (
  <span className="stamp" data-pruned>
    Pruned
  </span>
);

// A seller's promise as read from ENS: its terms and standing, or why it is not shown. `showRead`
// adds the "Read live" stamp and the time of the read.
export function PromiseRecord({
  live,
  showRead = false,
}: {
  live: LivePromise;
  showRead?: boolean;
}) {
  if (!("terms" in live)) {
    return (
      <>
        {live.pruned ? <PrunedStamp /> : null}
        <p className="promise-read">
          {live.pruned
            ? `Not shown: ${live.error}.`
            : `Could not read the record right now (${live.error}).`}
        </p>
      </>
    );
  }
  const pruned = live.reputation?.status === "pruned";
  return (
    <>
      {pruned ? <PrunedStamp /> : showRead ? <span className="stamp">Read live</span> : null}
      <dl className="terms">
        {live.terms.map(([term, meaning]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
      {live.reputation ? (
        <p className="promise-standing">
          {live.reputation.passes} passed, {live.reputation.fails} failed, {live.reputation.cancels}{" "}
          cancelled
        </p>
      ) : null}
      {showRead ? (
        <p className="promise-read">
          Read from ENS on Sepolia at <LocalTime iso={live.readAt.toISOString()} />
        </p>
      ) : null}
    </>
  );
}
