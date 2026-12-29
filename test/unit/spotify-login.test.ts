import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { isAdmin } from "../../src/server/admin/login";
import { api } from "../../src/server/api/app";
import { FakeSpotify } from "../fakes/spotify";

vi.mock("../../src/server/admin/login", () => ({ isAdmin: vi.fn() }));

const get = (path: string, site = "https://example.com") =>
  api.request(`${site}/api/admin/spotify${path}`, {}, env);

const goesTo = (response: Response) => response.headers.get("location") ?? "";

beforeEach(() => {
  vi.mocked(isAdmin).mockResolvedValue(true);
  vi.spyOn(console, "error").mockReturnValue();
  env.SPOTIFY_ID = "made-up-id";
  env.SPOTIFY_SECRET = "made-up-secret";
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("logs in from start to finish", async () => {
  const spotify = new FakeSpotify();
  const page = new URL(goesTo(await get("/login")));
  expect(page.origin).toBe("https://accounts.spotify.com");
  expect(Object.fromEntries(page.searchParams)).toEqual({
    client_id: "made-up-id",
    response_type: "code",
    redirect_uri: "https://example.com/api/admin/spotify/callback",
    // looking only. nothing that could control what's playing
    scope: "user-read-playback-state user-read-recently-played",
    state: expect.any(String),
  });
  const state = page.searchParams.get("state");
  expect(goesTo(await get(`/callback?code=a&state=${state}`))).toBe("/admin");
  expect(spotify.forms[0]).toEqual({
    grant_type: "authorization_code",
    code: "a",
    redirect_uri: "https://example.com/api/admin/spotify/callback",
  });
  expect(await (await get("")).json()).toEqual({
    available: true,
    endsAt: expect.any(Number),
  });
});

test("uses the local address spotify allows", async () => {
  const page = new URL(goesTo(await get("/login", "http://localhost:4321")));
  expect(page.searchParams.get("redirect_uri")).toBe(
    "http://127.0.0.1:4321/api/admin/spotify/callback",
  );
});

test.each(["?error=access_denied", "?code=a&state=wrong", "?code=a"])(
  "says it failed for %s",
  async (query) => {
    await get("/login");
    expect(goesTo(await get(`/callback${query}`))).toBe(
      "/admin?spotify=failed",
    );
  },
);

test("isn't there without the app's ID and secret, like in a preview", async () => {
  env.SPOTIFY_ID = undefined;
  expect((await get("/login")).status).toBe(404);
  expect(await (await get("")).json()).toMatchObject({ available: false });
});

test.each(["", "/login", "/callback?code=a&state=b"])(
  "%s refuses anyone who isn't logged in",
  async (path) => {
    vi.mocked(isAdmin).mockResolvedValue(false);
    expect((await get(path)).status).toBe(403);
  },
);
