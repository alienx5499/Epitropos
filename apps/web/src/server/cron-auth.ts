import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s).digest();

// Hashing first gives both sides one length, so the compare takes the same time whatever was sent.
// No secret configured means no caller is let in.
export const bearerMatches = (secret: string | undefined, header: string | null): boolean => {
  if (!secret || header === null) return false;
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
};
