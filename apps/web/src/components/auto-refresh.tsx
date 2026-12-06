"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Re-renders the server page on a timer while the tab is visible, so new rows appear without a
// reload. The interval matches the server cache, so a refresh never reads faster than it updates.
export function AutoRefresh({ everyMs }: { everyMs: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = setInterval(tick, everyMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, everyMs]);
  return null;
}
