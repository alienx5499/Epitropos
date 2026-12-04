import { countdown } from "../lib/countdown.ts";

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
  const top = 40 * left;
  const bottom = 40 * (1 - left);
  return (
    <div className="refund-clock">
      <svg viewBox="0 0 60 100" width="60" height="100" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id="glass-top">
            <path d="M10 8 H50 L32 48 H28 Z" />
          </clipPath>
          <clipPath id="glass-bottom">
            <path d="M28 52 H32 L50 92 H10 Z" />
          </clipPath>
        </defs>
        <rect
          x="0"
          y={48 - top}
          width="60"
          height={top}
          clipPath="url(#glass-top)"
          className="sand"
        />
        <rect
          x="0"
          y={92 - bottom}
          width="60"
          height={bottom}
          clipPath="url(#glass-bottom)"
          className="sand"
        />
        <path d="M10 8 H50 L32 48 H28 Z M28 52 H32 L50 92 H10 Z" className="glass" />
        <rect x="4" y="2" width="52" height="6" className="frame" />
        <rect x="4" y="92" width="52" height="6" className="frame" />
      </svg>
      <div>
        <p className="clock-time" role="timer" aria-live="off">
          {countdown(expiresAt, now)}
        </p>
        <p className="clock-note">until Hedera returns the payment on its own</p>
      </div>
    </div>
  );
}
