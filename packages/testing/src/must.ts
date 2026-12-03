// Narrows a value that a test knows is there, so a missing one fails the test loudly.
export const must = <T>(v: T | null | undefined): T => {
  if (v === null || v === undefined) throw new Error("expected a value, got nothing");
  return v;
};
