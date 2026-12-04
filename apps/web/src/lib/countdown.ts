// Time left before the scheduled refund fires, as m:ss.
export const countdown = (expiresAt: Date, now: Date): string => {
  const sec = Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
};
