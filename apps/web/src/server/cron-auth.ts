import { createHash, timingSafeEqual } from "node:crypto";

const digest = (s: string) => createHash("sha256").update(s).digest();

// Hashing first gives both sides one length, so the compare takes the same time whatever was sent.
// No secret configured means no caller is let in.
export const secretMatches = (secret: string | undefined, sent: string | null | undefined) =>
  Boolean(secret) && sent != null && timingSafeEqual(digest(sent), digest(secret as string));

export const bearerMatches = (secret: string | undefined, header: string | null): boolean =>
  Boolean(secret) && secretMatches(`Bearer ${secret}`, header);
