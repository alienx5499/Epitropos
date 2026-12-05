// Neon returns timestamps as Date or as text depending on the driver path; both become a Date.
export const date = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));
