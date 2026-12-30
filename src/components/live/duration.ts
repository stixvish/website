/** 5400 becomes "1 hour 30 minutes" */
export function duration(seconds: number) {
  const total = Math.round(seconds / 60);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const parts = [];
  if (hours > 0) parts.push(count(hours, "hour"));
  if (minutes > 0 || hours === 0) parts.push(count(minutes, "minute"));
  return parts.join(" ");
}

function count(amount: number, unit: string) {
  return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
}
