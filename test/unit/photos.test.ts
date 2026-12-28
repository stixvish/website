import { env } from "cloudflare:workers";
import { beforeEach, expect, test } from "vitest";
import { listPhotos } from "../../src/server/photos/store";

interface Row {
  id: string;
  fingerprint?: string;
  takenAt?: number;
  removedAt?: number | null;
  altText?: string | null;
  focalX?: number;
}

function addPhoto({
  id,
  fingerprint = `print-${id}`,
  takenAt = 0,
  removedAt = null,
  altText = "a cat",
  focalX = 50,
}: Row) {
  return env.DB.prepare(
    `INSERT INTO photos (
      id, fingerprint, width, height,
      taken_at, synced_at, removed_at, alt_text, focal_x
    ) VALUES (?, ?, 4000, 3000, ?, 0, ?, ?, ?)`,
  )
    .bind(id, fingerprint, takenAt, removedAt, altText, focalX)
    .run();
}

beforeEach(async () => {
  await env.DB.exec("DELETE FROM photos");
});

test("photos are listed newest first", async () => {
  await addPhoto({ id: "old", takenAt: 1 });
  await addPhoto({ id: "new", takenAt: 2 });
  const photos = await listPhotos(env.DB);
  expect(photos.map((photo) => photo.fingerprint)).toEqual([
    "print-new",
    "print-old",
  ]);
});

test("photos without alt text stay hidden", async () => {
  await addPhoto({ id: "hidden", altText: null });
  expect(await listPhotos(env.DB)).toEqual([]);
});

test("photos that left the album are gone", async () => {
  await addPhoto({ id: "removed", removedAt: 1 });
  expect(await listPhotos(env.DB)).toEqual([]);
});

test("the iCloud ID and dates are never listed", async () => {
  await addPhoto({ id: "a" });
  expect(await listPhotos(env.DB)).toEqual([
    {
      fingerprint: "print-a",
      width: 4000,
      height: 3000,
      altText: "a cat",
      focalX: 50,
      focalY: 50,
    },
  ]);
});

test.each([
  ["blank alt text", { id: "a", altText: "  " }],
  ["an impossible focal point", { id: "a", focalX: 101 }],
  ["an empty fingerprint", { id: "a", fingerprint: "" }],
  [
    "a fingerprint that isn't safe in an address",
    { id: "a", fingerprint: "a/b" },
  ],
])("the database refuses %s", async (_, row) => {
  await expect(addPhoto(row)).rejects.toThrow("CHECK constraint failed");
});
