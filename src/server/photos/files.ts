/** the longest side of each public version, in pixels */
export const SIZES = [400, 800, 1200, 1600, 2048];

export function publicName(fingerprint: string, size: number) {
  return `${fingerprint}/${size}.webp`;
}

export function originalName(fingerprint: string) {
  return `${fingerprint}.jpg`;
}

function stream(photo: ArrayBuffer) {
  return new Blob([photo]).stream();
}

async function savePublicFiles(env: Env, name: string, photo: ArrayBuffer) {
  for (const size of SIZES) {
    const result = await env.IMAGES.input(stream(photo))
      .transform({ width: size, height: size, fit: "scale-down" })
      .output({ format: "image/webp", quality: 80 });
    await env.PHOTOS.put(
      publicName(name, size),
      await result.response().arrayBuffer(),
      {
        httpMetadata: {
          contentType: "image/webp",
          // an edited photo gets new names, so these never change
          cacheControl: "public, max-age=31536000, immutable",
        },
      },
    );
  }
}

/**
 * saves every version of a photo, and returns its size the right way up.
 * Cloudflare turns the photo upright and removes its metadata as it does this.
 * a hidden photo only gets a private copy
 */
export async function savePhotoFiles(
  env: Env,
  fingerprint: string,
  photo: ArrayBuffer,
  hidden: boolean,
) {
  // the private copy, so new sizes never depend on Apple. it's a JPEG because
  // Cloudflare doesn't say how big a WebP can be
  const original = await env.IMAGES.input(stream(photo))
    .output({ format: "image/jpeg", quality: 90 })
    .then((result) => result.response().arrayBuffer());
  const info = await env.IMAGES.info(stream(original));
  if (!("width" in info)) throw new Error("the photo has no size");

  if (!hidden) await savePublicFiles(env, fingerprint, photo);
  await env.ORIGINALS.put(originalName(fingerprint), original, {
    httpMetadata: { contentType: "image/jpeg" },
  });
  return { width: info.width, height: info.height };
}

/** makes the public files again from the private copy */
export async function restorePublicFiles(env: Env, fingerprint: string) {
  const original = await env.ORIGINALS.get(originalName(fingerprint));
  if (!original) throw new Error("the private copy is missing");
  await savePublicFiles(env, fingerprint, await original.arrayBuffer());
}

/** a photo for the admin page. works for hidden photos too */
export async function readForAdmin(env: Env, fingerprint: string) {
  return (
    (await env.PHOTOS.get(publicName(fingerprint, 800))) ??
    (await env.ORIGINALS.get(originalName(fingerprint)))
  );
}

export async function deletePublicFiles(env: Env, fingerprint: string) {
  await env.PHOTOS.delete(SIZES.map((size) => publicName(fingerprint, size)));
}

export async function deletePrivateCopy(env: Env, fingerprint: string) {
  await env.ORIGINALS.delete(originalName(fingerprint));
}
