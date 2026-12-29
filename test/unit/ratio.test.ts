import { expect, test } from "vitest";
import { parseRatio } from "../../src/components/admin/ratio";

test.each([
  ["16:9", 16 / 9],
  ["3/4", 0.75],
  ["1200x630", 1200 / 630],
  [" 4 : 3 ", 4 / 3],
  ["1.5", 1.5],
])("%s is a shape", (text, ratio) => {
  expect(parseRatio(text)).toBeCloseTo(ratio);
});

test.each(["", "16:", ":9", "0:1", "1:0", "wide", "1:2:3", "100:1", "-4:3"])(
  '"%s" isn\'t a shape',
  (text) => {
    expect(parseRatio(text)).toBeNull();
  },
);
