export type Summary = { n: number; p50: number; p95: number; min: number; max: number };

// Nearest-rank percentiles: with a few dozen samples, interpolation would invent precision.
export const summarize = (xs: readonly number[]): Summary | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const rank = (p: number) => s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)] as number;
  return {
    n: s.length,
    p50: rank(50),
    p95: rank(95),
    min: s[0] as number,
    max: s.at(-1) as number,
  };
};

export const parseServerTiming = (header: string): Record<string, number> =>
  Object.fromEntries(
    header.split(",").flatMap((part) => {
      const m = part.trim().match(/^([\w-]+);dur=([\d.]+)$/);
      return m ? [[m[1] as string, Number(m[2])]] : [];
    }),
  );

export const printTable = (rows: Record<string, readonly number[]>): void => {
  console.log(
    `${"metric".padEnd(12)}${"n".padStart(5)}${"p50".padStart(11)}${"p95".padStart(11)}${"min".padStart(11)}${"max".padStart(11)}`,
  );
  for (const [name, xs] of Object.entries(rows)) {
    const s = summarize(xs);
    if (!s) continue;
    const f = (v: number) => v.toFixed(3).padStart(11);
    console.log(
      `${name.padEnd(12)}${String(s.n).padStart(5)}${f(s.p50)}${f(s.p95)}${f(s.min)}${f(s.max)}`,
    );
  }
};
