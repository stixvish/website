const HOUR = 60 * 60 * 1000;
const START = 9;
const END = 17;

// handles daylight saving, which a fixed offset wouldn't
const chicago = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  weekday: "short",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  hourCycle: "h23",
});

/** when today's work hours began, or null if i'm not at work right now */
export function workStart(now: number) {
  const parts = Object.fromEntries(
    chicago.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  const hour = Number(parts.hour);
  const isWeekend = parts.weekday === "Sat" || parts.weekday === "Sun";
  if (isWeekend || hour < START || hour >= END) return null;
  const sinceStart =
    (hour - START) * HOUR +
    Number(parts.minute) * 60 * 1000 +
    Number(parts.second) * 1000;
  return Math.floor(now / 1000) * 1000 - sinceStart;
}
