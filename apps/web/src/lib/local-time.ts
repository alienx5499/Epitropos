export type TimeShape = {
  readonly timeZone?: string;
  readonly date?: boolean;
  readonly seconds?: boolean;
};

// The reader's own clock first, with the UTC offset so a screenshot still says when it was.
export const localTime = (iso: string, shape: TimeShape = {}): string => {
  const { timeZone, date = false, seconds = true } = shape;
  const parts = new Intl.DateTimeFormat("en-GB", {
    ...(date && { month: "2-digit", day: "2-digit" }),
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds && { second: "2-digit" }),
    hourCycle: "h23",
    timeZone,
    timeZoneName: "longOffset",
  }).formatToParts(new Date(iso));
  const pick = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const raw = pick("timeZoneName").replace("GMT", "UTC");
  const offset = /^UTC([+-]00:00)?$/.test(raw) || raw === "" ? "UTC" : raw;
  const day = date ? `${pick("month")}-${pick("day")} ` : "";
  const clock = [pick("hour"), pick("minute"), ...(seconds ? [pick("second")] : [])].join(":");
  return `${day}${clock} (${offset})`;
};
