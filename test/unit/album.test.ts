import { afterEach, expect, test, vi } from "vitest";
import { downloadPhoto, readAlbum } from "../../src/server/photos/album";
import { fakeICloud, LINK, type FakePhoto } from "../fakes/icloud";

afterEach(() => {
  vi.restoreAllMocks();
});

async function fingerprints(photos: FakePhoto[]) {
  fakeICloud(photos);
  const album = await readAlbum(LINK);
  return album.photos.map((photo) => photo.fingerprint);
}

test("locations are never asked for", async () => {
  const { queries } = fakeICloud([{ id: "a" }]);
  await readAlbum(LINK);
  expect(queries[0]?.desiredKeys.length).toBeGreaterThan(0);
  expect(queries[0]?.desiredKeys.join()).not.toMatch(/location/i);
});

test("every page is read", async () => {
  const many = Array.from({ length: 250 }, (_, n) => ({ id: `photo-${n}` }));
  expect(await fingerprints(many)).toHaveLength(250);
});

test("fingerprints are safe to use in an address", async () => {
  expect(await fingerprints([{ id: "a", original: "AB+/cd==" }])).toEqual([
    "AB-_cd",
  ]);
});

test("an edited photo uses its edited version", async () => {
  expect(
    await fingerprints([{ id: "a", original: "uncropped", edit: "cropped" }]),
  ).toEqual(["cropped"]);
});

test("an edited photo never falls back to its original", async () => {
  fakeICloud([{ id: "a" }, { id: "b", adjusted: true }]);
  const { photos, skipped } = await readAlbum(LINK);
  expect(photos.map((photo) => photo.id)).toEqual(["a"]);
  expect(skipped).toBe(1);
});

test("videos are left out", async () => {
  expect(await fingerprints([{ id: "a", duration: 3 }])).toEqual([]);
});

test("a reply that has changed stops the sync", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ results: [] }),
  );
  await expect(readAlbum(LINK)).rejects.toThrow("iCloud's reply has changed");
});

test("errors never include the link", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error(`no ${LINK}`));
  await expect(readAlbum(LINK)).rejects.toThrow(/^couldn't reach iCloud$/);
});

test("nothing is downloaded from anywhere but Apple", async () => {
  const { downloads } = fakeICloud([]);
  await expect(
    downloadPhoto({
      id: "a",
      fingerprint: "a",
      takenAt: 0,
      bytes: 1,
      url: "https://icloud.com.example.com/photo",
    }),
  ).rejects.toThrow("isn't Apple's");
  expect(downloads).toEqual([]);
});
