/**
 * where to line up a cropped photo so its focal point sits as close to the middle
 * as it can. use the result as the CSS object-position.
 *
 * the focal point can't be used directly. object-position: 70% puts the point 70%
 * across the crop, not in the middle of it
 */
export function cropPosition(
  photo: { width: number; height: number; focalX: number; focalY: number },
  shape: number,
) {
  const stretch = photo.width / photo.height / shape;
  // a crop only ever cuts the sides or the top and bottom, never both
  const x = center(photo.focalX / 100, stretch);
  const y = center(photo.focalY / 100, 1 / stretch);
  return `${x}% ${y}%`;
}

/** `size` is how many times longer the photo is than the space it has to fit */
function center(point: number, size: number) {
  if (size <= 1) return 50;
  const position = (point * size - 0.5) / (size - 1);
  return Math.round(Math.min(Math.max(position, 0), 1) * 1000) / 10;
}
