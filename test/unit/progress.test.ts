import { expect, test } from "vitest";
import { clock, positionAt } from "../../src/components/live/progress";

const progress = { position: 50_000, length: 200_000, checkedAt: 1000 };

test.each([
  ["moves on since the check", 11_000, 60_000],
  ["stops at the end", 900_000, 200_000],
  ["never goes below zero", -90_000, 0],
])("%s", (_, now, expected) => {
  expect(positionAt(progress, now)).toBe(expected);
});

test.each([
  [0, "0:00"],
  [83_000, "1:23"],
  [3_600_000, "60:00"],
])("%i is written as %s", (time, expected) => {
  expect(clock(time)).toBe(expected);
});
