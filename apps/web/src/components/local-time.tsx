"use client";

import { useEffect, useState } from "react";
import { localTime, type TimeShape } from "../lib/local-time.ts";

// The server renders UTC (it cannot know the reader's zone); the browser then swaps in local time.
export function LocalTime({ iso, ...shape }: { iso: string } & Omit<TimeShape, "timeZone">) {
  const { date, seconds } = shape;
  const [text, setText] = useState(() => localTime(iso, { timeZone: "UTC", date, seconds }));
  useEffect(() => setText(localTime(iso, { date, seconds })), [iso, date, seconds]);
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {text}
    </time>
  );
}
