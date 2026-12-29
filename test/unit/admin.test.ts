import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { isAdmin } from "../../src/server/admin/login";
import { api } from "../../src/server/api/app";
import { originalName, publicName } from "../../src/server/photos/files";
import { listForAdmin, listPhotos } from "../../src/server/photos/store";
import { fakeICloud, LINK, type FakePhoto } from "../fakes/icloud";

// login.test.ts checks the real login. here we decide who's logged in
vi.mock("../../src/server/admin/login", () => ({ isAdmin: vi.fn() }));

const SITE = "https://example.com";
const DETAILS = { altText: "a cat", focalX: 10, focalY: 90 };

function ask(method: string, path: string, body?: unknown, origin = SITE) {
  return api.request(
    `${SITE}/api/admin${path}`,
    {
      method,
      headers: { origin, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
}

function syncWith(...photos: FakePhoto[]) {
  fakeICloud(photos);
  return exports.PhotoSync.getByName("main").sync();
}

const isPublic = async (fingerprint: string) =>
  (await env.PHOTOS.head(publicName(fingerprint, 400))) !== null;

const hide = (id: string, hidden = true) =>
  ask("PUT", `/photos/${id}/visibility`, { hidden });

beforeEach(async () => {
  env.ALBUM_LINK = LINK;
  vi.mocked(isAdmin).mockResolvedValue(true);
  vi.spyOn(console, "log").mockReturnValue();
  vi.spyOn(console, "error").mockReturnValue();
  await env.DB.exec("DELETE FROM photos");
  await syncWith({ id: "a" }, { id: "b" }, { id: "c" });
  await env.DB.exec("UPDATE photos SET alt_text = 'photo ' || id");
});

afterEach(() => {
  vi.restoreAllMocks();
});

test.each([
  ["GET", "/photos"],
  ["GET", "/images/a"],
  ["PUT", "/photos/a/details"],
  ["PUT", "/photos/a/visibility"],
  ["POST", "/sync"],
])("%s %s refuses anyone who isn't logged in", async (method, path) => {
  vi.mocked(isAdmin).mockResolvedValue(false);
  const response = await ask(method, path, method === "GET" ? undefined : {});
  expect(response.status).toBe(403);
});

test("another site can't make changes with my login", async () => {
  const response = await ask(
    "PUT",
    "/photos/a/details",
    DETAILS,
    "https://evil.example",
  );
  expect(response.status).toBe(403);
  expect((await listForAdmin(env.DB))[0]?.altText).not.toBe("a cat");
});

test("writing alt text puts a photo on the site", async () => {
  await env.DB.exec("UPDATE photos SET alt_text = NULL");
  expect(await listPhotos(env.DB)).toEqual([]);
  await ask("PUT", "/photos/a/details", DETAILS);
  expect(await listPhotos(env.DB)).toMatchObject([DETAILS]);
});

test("clearing the alt text takes it off again", async () => {
  await ask("PUT", "/photos/a/details", { ...DETAILS, altText: "  " });
  expect(await listPhotos(env.DB)).toHaveLength(2);
});

test("saving a focal point clears its review flag", async () => {
  await env.DB.exec("UPDATE photos SET focal_needs_review = 1");
  await ask("PUT", "/photos/a/details", DETAILS);
  const photos = await listForAdmin(env.DB);
  expect(photos.find((photo) => photo.id === "a")?.focalNeedsReview).toBe(
    false,
  );
});

test("photos without alt text are listed first", async () => {
  await env.DB.exec("UPDATE photos SET alt_text = NULL WHERE id = 'c'");
  expect((await listForAdmin(env.DB))[0]?.id).toBe("c");
});

test.each([
  ["a focal point off the photo", { ...DETAILS, focalX: 101 }],
  ["something missing", { altText: "a cat" }],
  ["something extra", { ...DETAILS, id: "b" }],
])("details with %s are refused", async (_, body) => {
  expect((await ask("PUT", "/photos/a/details", body)).status).toBe(400);
});

test("a photo that doesn't exist can't be changed", async () => {
  expect((await ask("PUT", "/photos/nope/details", DETAILS)).status).toBe(404);
  expect((await hide("nope")).status).toBe(404);
});

test("hiding a photo removes its public files, but not the private copy", async () => {
  expect((await hide("a")).status).toBe(200);
  expect(await listPhotos(env.DB)).toHaveLength(2);
  expect(await isPublic("a")).toBe(false);
  expect(await env.ORIGINALS.head(originalName("a"))).not.toBeNull();
  // I can still see it
  expect((await ask("GET", "/images/a")).status).toBe(200);
});

test("showing it again brings back its files, without asking iCloud", async () => {
  await hide("a");
  const { downloads } = fakeICloud([]);
  expect((await hide("a", false)).status).toBe(200);
  expect(await isPublic("a")).toBe(true);
  expect(await listPhotos(env.DB)).toHaveLength(3);
  expect(downloads).toEqual([]);
});

test("a hidden photo stays hidden when it syncs", async () => {
  await hide("a");
  await syncWith({ id: "a" }, { id: "b" }, { id: "c" });
  expect(await isPublic("a")).toBe(false);
  // even when it's edited
  await syncWith({ id: "a", edit: "edited" }, { id: "b" }, { id: "c" });
  expect(await isPublic("edited")).toBe(false);
  // or taken out of the album and added again
  await syncWith({ id: "b" }, { id: "c" });
  await syncWith({ id: "new", original: "edited" }, { id: "b" }, { id: "c" });
  expect(await isPublic("edited")).toBe(false);
  expect(await listPhotos(env.DB)).toHaveLength(2);
});

test("hiding one of two identical photos keeps the other's files", async () => {
  await syncWith(
    { id: "a" },
    { id: "b" },
    { id: "c" },
    { id: "twin", original: "a" },
  );
  await hide("twin");
  expect(await isPublic("a")).toBe(true);
});

test("hiding a photo waits for a sync to finish", async () => {
  fakeICloud([{ id: "a", edit: "edited" }, { id: "b" }, { id: "c" }]);
  const answer = vi.mocked(globalThis.fetch).getMockImplementation();
  let started = () => {};
  const downloading = new Promise<void>((resolve) => (started = resolve));
  vi.mocked(globalThis.fetch).mockImplementation(async (...request) => {
    if (String(request[0]).includes("icloud-content")) {
      started();
      await scheduler.wait(200);
    }
    return answer?.(...request) ?? Response.error();
  });
  const syncing = exports.PhotoSync.getByName("main").sync();
  await downloading;
  await hide("a");
  await syncing;
  expect(await isPublic("edited")).toBe(false);
});

test("the sync button syncs", async () => {
  fakeICloud([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]);
  const response = await ask("POST", "/sync");
  expect(await response.json()).toMatchObject({ saved: 1 });
});
