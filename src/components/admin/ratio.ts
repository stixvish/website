/** reads a shape like "16:9", "4/3", "1200x630" or "1.5" as width over height */
export function parseRatio(text: string) {
  const [width, height = 1, ...rest] = text
    .trim()
    .split(/\s*[:/x×]\s*/i)
    .map((part) => (part === "" ? NaN : Number(part)));
  const ratio = Number(width) / height;
  // anything more extreme is a typo, and too thin to see
  if (rest.length > 0 || !(ratio >= 0.2 && ratio <= 5)) return null;
  return ratio;
}
