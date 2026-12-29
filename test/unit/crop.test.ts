import { expect, test } from "vitest";
import { cropPosition } from "../../src/shared/crop";

const wide = { width: 400, height: 200 };
const tall = { width: 200, height: 400 };

test("a point in the middle stays in the middle", () => {
  expect(cropPosition({ ...wide, focalX: 50, focalY: 50 }, 1)).toBe("50% 50%");
});

test("the point is moved to the middle of the crop", () => {
  // the crop is 200 wide and the point is at 240, so it starts at 140 of 200
  expect(cropPosition({ ...wide, focalX: 60, focalY: 50 }, 1)).toBe("70% 50%");
  expect(cropPosition({ ...tall, focalX: 50, focalY: 40 }, 1)).toBe("50% 30%");
});

test("a point near an edge stops at the edge", () => {
  expect(cropPosition({ ...wide, focalX: 95, focalY: 50 }, 1)).toBe("100% 50%");
  expect(cropPosition({ ...wide, focalX: 5, focalY: 50 }, 1)).toBe("0% 50%");
});

test("a side that isn't cropped stays put", () => {
  expect(cropPosition({ ...wide, focalX: 50, focalY: 90 }, 1)).toBe("50% 50%");
  expect(cropPosition({ ...wide, focalX: 90, focalY: 90 }, 2)).toBe("50% 50%");
});
