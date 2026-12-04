import { countdown } from "../lib/countdown.ts";
import { Hourglass } from "./hourglass.tsx";

// The hourglass empties as the scheduled refund comes due: rose sand above is time left.
export function RefundClock({
  startedAt,
  expiresAt,
  now,
}: {
  startedAt: Date;
  expiresAt: Date;
  now: Date;
}) {
  const total = Math.max(1, expiresAt.getTime() - startedAt.getTime());
  const left = Math.min(1, Math.max(0, (expiresAt.getTime() - now.getTime()) / total));
  return (
    <div className="refund-clock">
      <Hourglass left={left} vw={12} running={left > 0} tick />
      <div>
        <p className="clock-time" role="timer" aria-live="off">
          {countdown(expiresAt, now)}
        </p>
        <p className="clock-note">until Hedera returns the payment on its own</p>
      </div>
    </div>
  );
}
