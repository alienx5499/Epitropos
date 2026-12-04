// How far a pinned track has been scrolled: 0 while its top is at or below the top of the
// viewport, 1 once its last screen is reached. A track no taller than the viewport never moves.
export const trackProgress = (top: number, height: number, viewport: number): number => {
  const span = height - viewport;
  return span <= 0 ? 0 : Math.min(1, Math.max(0, -top / span));
};

// Which of `beats` equal parts of the track the progress falls in, the last one included at 1.
export const beatAt = (progress: number, beats: number): number =>
  Math.min(beats - 1, Math.max(0, Math.floor(progress * beats)));
