import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { originalName, publicName } from "../../src/server/photos/files";
import { listPhotos } from "../../src/server/photos/store";
import { fakeICloud, LINK, type FakePhoto } from "../fakes/icloud";

const DAY = 24 * 60 * 60 * 1000;
const a = { id: "a" };
const b = { id: "b" };
const c = { id: "c" };

function syncWith(...photos: FakePhoto[]) {
  fakeICloud(photos);
  return exports.PhotoSync.getByName("main").sync();
}

const isPublic = async (fingerprint: string) =>
  (await env.PHOTOS.head(publicName(fingerprint, 400))) !== null;

const hasPrivateCopy = async (fingerprint: string) =>
  (await env.ORIGINALS.head(originalName(fingerprint))) !== null;

async function listed() {
  const photos = await listPhotos(env.DB);
  return photos.map((photo) => photo.fingerprint).sort();
}

function row(id: string) {
  return env.DB.prepare("SELECT * FROM photos WHERE id = ?").bind(id).first();
}

/** pretends a photo left the album this many days ago */
function removedDaysAgo(id: string, days: number) {
  return env.DB.prepare("UPDATE photos SET removed_at = ? WHERE id = ?")
    .bind(Date.now() - days * DAY, id)
    .run();
}

let errors: string[] = [];

// every test starts with three photos on the site, all with alt text
beforeEach(async () => {
  env.ALBUM_LINK = LINK;
  errors = [];
  vi.spyOn(console, "log").mockReturnValue();
  vi.spyOn(console, "error").mockImplementation((...line) => {
    errors.push(line.join(" "));
  });
  await env.DB.exec("DELETE FROM photos");
  await syncWith(a, b, c);
  await env.DB.exec(
    "UPDATE photos SET alt_text = 'photo ' || id, focal_x = 20",
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("a photo that leaves the album comes off the site", async () => {
  expect(await syncWith(a, b)).toMatchObject({ removed: 1, forgotten: 0 });
  expect(await listed()).toEqual(["a", "b"]);
  expect(await isPublic("c")).toBe(false);
  expect(await isPublic("a")).toBe(true);
});

test("its private copy and alt text are kept", async () => {
  await syncWith(a, b);
  expect(await hasPrivateCopy("c")).toBe(true);
  expect(await row("c")).toMatchObject({ alt_text: "photo c" });
});

test("they're kept for 30 days, then deleted", async () => {
  await syncWith(a, b);
  await removedDaysAgo("c", 29);
  expect(await syncWith(a, b)).toMatchObject({ forgotten: 0 });
  await removedDaysAgo("c", 31);
  expect(await syncWith(a, b)).toMatchObject({ forgotten: 1 });
  expect(await hasPrivateCopy("c")).toBe(false);
  expect(await row("c")).toBeNull();
});

test("a photo that comes back is restored", async () => {
  await syncWith(a, b);
  await syncWith(a, b, c);
  expect(await listed()).toEqual(["a", "b", "c"]);
  expect(await isPublic("c")).toBe(true);
  expect(await row("c")).toMatchObject({
    alt_text: "photo c",
    focal_x: 20,
    focal_needs_review: 0,
  });
});

test("a photo that comes back with a new ID is restored too", async () => {
  await syncWith(a, b);
  await syncWith(a, b, { id: "new", original: "c" });
  expect(await row("new")).toMatchObject({ alt_text: "photo c", focal_x: 20 });
  expect(await row("c")).toBeNull();
});

test("a failed read deletes nothing", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response("error", { status: 503 }),
  );
  expect(await exports.PhotoSync.getByName("main").sync()).toBeNull();
  expect(await listed()).toEqual(["a", "b", "c"]);
});

test("losing the album halfway through reading it deletes nothing", async () => {
  fakeICloud([a]);
  const answer = vi.mocked(globalThis.fetch).getMockImplementation();
  let requests = 0;
  vi.mocked(globalThis.fetch).mockImplementation(async (...request) => {
    // the album opens and the first page arrives, but not the second
    if (++requests > 2 || !answer) throw new Error("offline");
    return answer(...request);
  });
  expect(await exports.PhotoSync.getByName("main").sync()).toBeNull();
  expect(await listed()).toEqual(["a", "b", "c"]);
});

test.each([
  ["most of the album", [a]],
  ["all of the album", []],
])("losing %s at once deletes nothing", async (_, photos) => {
  expect(await syncWith(...photos)).toMatchObject({ removed: 0 });
  expect(await listed()).toEqual(["a", "b", "c"]);
  expect(errors.join()).toContain("paused deleting");
});

test("new photos still arrive while deleting is paused", async () => {
  expect(await syncWith(a, { id: "new" })).toMatchObject({
    removed: 0,
    saved: 1,
  });
});

test("a photo we can't use right now isn't treated as deleted", async () => {
  await syncWith(a, b, { id: "c", adjusted: true });
  expect(await listed()).toEqual(["a", "b", "c"]);
});

test("removing one of two identical photos keeps the other's files", async () => {
  const twin = { id: "twin", original: "a" };
  await syncWith(a, b, c, twin);
  await syncWith(a, b, c);
  expect(await isPublic("a")).toBe(true);
  await removedDaysAgo("twin", 31);
  await syncWith(a, b, c);
  expect(await row("twin")).toBeNull();
  expect(await hasPrivateCopy("a")).toBe(true);
});
