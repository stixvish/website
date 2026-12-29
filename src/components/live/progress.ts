import type { Progress } from "../../shared/live";

/** where a song is by now, going by where it was at the last check */
export function positionAt(progress: Progress, now: number) {
  const { position, length, checkedAt } = progress;
  return Math.min(Math.max(position + now - checkedAt, 0), length);
}

/** 83000 becomes 1:23 */
export function clock(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
