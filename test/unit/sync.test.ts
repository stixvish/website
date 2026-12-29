import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { originalName, publicName } from "../../src/server/photos/files";
import { fakeICloud, LINK } from "../fakes/icloud";

const sync = () => exports.PhotoSync.getByName("main").sync();

async function filesIn(bucket: R2Bucket) {
  const { objects } = await bucket.list();
  return objects.map((file) => file.key);
}

async function rows() {
  const { results } = await env.DB.prepare(
    "SELECT * FROM photos ORDER BY id",
  ).all();
  return results;
}

let logged: unknown[] = [];

beforeEach(async () => {
  env.ALBUM_LINK = LINK;
  logged = [];
  for (const level of ["log", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...line) => {
      logged.push(line);
    });
  }
  await env.DB.exec("DELETE FROM photos");
  for (const bucket of [env.PHOTOS, env.ORIGINALS]) {
    await bucket.delete(await filesIn(bucket));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("a new photo is saved the right way up, in every size", async () => {
  fakeICloud([{ id: "a", takenAt: 5 }]);
  expect(await sync()).toEqual({
    inAlbum: 1,
    saved: 1,
    failed: 0,
    waiting: 0,
    skipped: 0,
    removed: 0,
    forgotten: 0,
  });
  expect(await rows()).toMatchObject([
    { id: "a", fingerprint: "a", width: 40, height: 60, taken_at: 5 },
  ]);
  expect(await filesIn(env.PHOTOS)).toHaveLength(5);
  expect(await filesIn(env.ORIGINALS)).toEqual([originalName("a")]);
  const file = await env.PHOTOS.get(publicName("a", 400));
  expect(file?.httpMetadata?.contentType).toBe("image/webp");
});

test("a new photo stays hidden", async () => {
  fakeICloud([{ id: "a" }]);
  await sync();
  expect(await rows()).toMatchObject([{ alt_text: null }]);
});

test("only a few photos are saved in each run, newest first", async () => {
  fakeICloud([1, 2, 3, 4].map((n) => ({ id: `p${n}`, takenAt: n })));
  expect(await sync()).toMatchObject({ saved: 3, waiting: 1 });
  expect((await rows()).map((row) => row.id)).toEqual(["p2", "p3", "p4"]);
  expect(await sync()).toMatchObject({ saved: 1, waiting: 0 });
});

test("photos that haven't changed aren't downloaded again", async () => {
  const { downloads } = fakeICloud([{ id: "a" }]);
  await sync();
  await sync();
  expect(downloads).toEqual(["a"]);
});

test("an edit replaces the files, keeps the alt text and flags the focal point", async () => {
  fakeICloud([{ id: "a", original: "before" }]);
  await sync();
  await env.DB.exec("UPDATE photos SET alt_text = 'a cat'");
  fakeICloud([{ id: "a", original: "before", edit: "after" }]);
  await sync();
  expect(await rows()).toMatchObject([
    { fingerprint: "after", alt_text: "a cat", focal_needs_review: 1 },
  ]);
  expect(await filesIn(env.ORIGINALS)).toEqual([originalName("after")]);
  expect(await env.PHOTOS.head(publicName("before", 400))).toBeNull();
});

test("editing one of two identical photos keeps the other's files", async () => {
  fakeICloud([
    { id: "a", original: "same" },
    { id: "b", original: "same" },
  ]);
  await sync();
  fakeICloud([
    { id: "a", original: "same", edit: "after" },
    { id: "b", original: "same" },
  ]);
  await sync();
  expect(await env.PHOTOS.head(publicName("same", 400))).not.toBeNull();
});

test("photos that fail don't hold up the others, or get listed", async () => {
  const broken = [7, 8, 9].map((n) => ({
    id: `broken${n}`,
    takenAt: n,
    broken: true,
  }));
  fakeICloud([...broken, { id: "fine", takenAt: 1 }]);
  expect(await sync()).toMatchObject({ saved: 0, failed: 3, waiting: 4 });
  expect(await sync()).toMatchObject({ saved: 1, waiting: 3 });
  expect(await rows()).toMatchObject([{ id: "fine" }]);
});

test("two syncs never run at once", async () => {
  fakeICloud([{ id: "a" }]);
  const results = await Promise.all([sync(), sync()]);
  expect(results.filter((result) => result === null)).toHaveLength(1);
});

test("without an album link, nothing happens", async () => {
  env.ALBUM_LINK = undefined;
  const { queries } = fakeICloud([{ id: "a" }]);
  expect(await sync()).toBeNull();
  expect(queries).toEqual([]);
});

test("logs never include the link or a photo's ID", async () => {
  fakeICloud([{ id: "private-id", broken: true }, { id: "another-id" }]);
  await sync();
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error(LINK));
  await sync();
  const text = JSON.stringify(logged);
  expect(text).toContain("couldn't save a photo");
  expect(text).toContain("couldn't reach iCloud");
  expect(text).not.toMatch(/icloud\.com|private-id|another-id/);
});
