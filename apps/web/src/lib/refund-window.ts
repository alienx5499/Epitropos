// The hero hourglass runs one refund window, turns over, and starts again. Given the time since
// it first started, this says which round it is in, how much sand is left and whether it is turning.
// The glass turns over in 2 s (hourglass.css); the phase ends just after it lands, so the sand
// drops onto the neck of the upper bulb almost at once instead of hanging upside down.
export const TURN_MS = 2300;

export const windowPhase = (
  elapsedMs: number,
  windowSec: number,
): { round: number; left: number; turning: boolean } => {
  const run = windowSec * 1000;
  const cycle = run + TURN_MS;
  const t = elapsedMs % cycle;
  const round = Math.floor(elapsedMs / cycle);
  return t < run ? { round, left: 1 - t / run, turning: false } : { round, left: 0, turning: true };
};
