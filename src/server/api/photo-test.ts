import { Hono } from "hono";

// an experiment that only runs on a preview. it never gets merged.

const sizes = [400, 800, 1200, 1600, 2048];

/** makes the longest side `size` pixels, without ever enlarging the photo */
const resize = (images: ImagesBinding, photo: ArrayBuffer, size: number) =>
  images
    .input(new Blob([photo]).stream())
    .transform({ width: size, height: size, fit: "scale-down" })
    .output({ format: "image/webp", quality: 80 });

export const photoTest = new Hono<{ Bindings: Env }>();

photoTest.post("/info", async (c) => {
  const photo = await c.req.arrayBuffer();
  return c.json(await c.env.IMAGES.info(new Blob([photo]).stream()));
});

// makes every size in one request, like the real sync would
photoTest.post("/all", async (c) => {
  const photo = await c.req.arrayBuffer();
  const results = [];
  for (const size of sizes) {
    const result = await resize(c.env.IMAGES, photo, size);
    const image = await result.response().arrayBuffer();
    results.push({ size, bytes: image.byteLength });
  }
  return c.json(results);
});

photoTest.post("/:size{[0-9]+}", async (c) => {
  const size = Number(c.req.param("size"));
  if (!sizes.includes(size)) return c.notFound();
  const result = await resize(c.env.IMAGES, await c.req.arrayBuffer(), size);
  return result.response();
});
