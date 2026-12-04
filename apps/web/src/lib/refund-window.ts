// The hero hourglass runs one refund window, turns over, and starts again. Given the time since
// it first started, this says which round it is in, how much sand is left and whether it is turning.
export const TURN_MS = 2600;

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
