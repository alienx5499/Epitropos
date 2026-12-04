// The visitor's last paid call, kept in this browser only so the timeline comes back after they
// leave the page mid-call. Storage can be missing or blocked, so every access is guarded.
const KEY = "epitropos:last-run";
const KEEP_MS = 15 * 60 * 1000;

export type SavedRun = { readonly kind: string; readonly escrowId: string; readonly at: number };

export const saveRun = (kind: string, escrowId: string, now = Date.now()): void => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ kind, escrowId, at: now }));
  } catch {
    // Without storage the page still works; it only forgets the call on reload.
  }
};

export const loadRun = (now = Date.now()): SavedRun | null => {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<SavedRun>;
    if (typeof r.kind !== "string" || typeof r.escrowId !== "string" || typeof r.at !== "number") {
      return null;
    }
    return now - r.at <= KEEP_MS ? (r as SavedRun) : null;
  } catch {
    return null;
  }
};
