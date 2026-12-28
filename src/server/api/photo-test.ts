import { exports } from "cloudflare:workers";
import { Hono } from "hono";

// an experiment that only runs on a preview. it never gets merged.

const sizes = [400, 800, 1200, 1600, 2048];

/** makes the longest side `size` pixels, without ever enlarging the photo */
const resize = (images: ImagesBinding, photo: ArrayBuffer, size: number) =>
  images
    .input(new Blob([photo]).stream())
    .transform({ width: size, height: size, fit: "scale-down" })
    .output({ format: "image/webp", quality: 80 });

export async function resizeAll(images: ImagesBinding, photo: ArrayBuffer) {
  const results = [];
  for (const size of sizes) {
    const result = await resize(images, photo, size);
    const image = await result.response().arrayBuffer();
    results.push({ size, bytes: image.byteLength });
  }
  return results;
}

/** keeps the processor busy for a second or so, to see if we get stopped */
export function burn() {
  let total = 0;
  for (let n = 0; n < 1_500_000_000; n++) total = (total + n) | 0;
  return total;
}

export const photoTest = new Hono<{ Bindings: Env }>();

photoTest.post("/info", async (c) => {
  const photo = await c.req.arrayBuffer();
  return c.json(await c.env.IMAGES.info(new Blob([photo]).stream()));
});

// makes every size in one request, like the real sync would
photoTest.post("/all", async (c) =>
  c.json(await resizeAll(c.env.IMAGES, await c.req.arrayBuffer())),
);

photoTest.post("/lab/all", async (c) => {
  const lab = exports.PhotoLab.getByName("main");
  return c.json(await lab.resizeAll(await c.req.arrayBuffer()));
});

photoTest.post("/burn", (c) => c.json({ total: burn() }));

photoTest.post("/lab/burn", async (c) => {
  const lab = exports.PhotoLab.getByName("main");
  return c.json({ total: await lab.burn() });
});

photoTest.post("/:size{[0-9]+}", async (c) => {
  const size = Number(c.req.param("size"));
  if (!sizes.includes(size)) return c.notFound();
  const result = await resize(c.env.IMAGES, await c.req.arrayBuffer(), size);
  return result.response();
});
