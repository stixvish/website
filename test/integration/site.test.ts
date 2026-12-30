import { createTestServer } from "@cloudflare/test-server";
import { bindings } from "cf/config";
import { afterAll, beforeAll, expect, test } from "vitest";

// runs the real build, so `pnpm build` has to come first
const server = createTestServer({
  workers: [
    {
      projectDir: "./",
      // blank, so tests never use my real keys to reach a real service
      envOverrides: {
        ALBUM_LINK: bindings.text(""),
        SPOTIFY_ID: bindings.text(""),
        SPOTIFY_SECRET: bindings.text(""),
        XBOX_KEY: bindings.text(""),
        WAKATIME_TOKEN: bindings.text(""),
        FOCUS_TOKEN: bindings.text("made-up-token"),
      },
    },
  ],
  remoteBindings: false,
});

beforeAll(() => server.listen());
afterAll(() => server.close());

test("the home page loads", async () => {
  const response = await server.fetch("/");
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("vishesh gupta");
});

test("the API is up", async () => {
  const response = await server.fetch("/api/health");
  expect(await response.json()).toEqual({ ok: true });
});

test("the API reaches the live hub", async () => {
  const response = await server.fetch("/api/live");
  expect(await response.json()).toEqual({
    now: expect.any(Number),
    music: { status: "recent", song: null, progress: null },
    games: { status: "recent", game: null },
    coding: { status: "recent", week: null },
    focus: null,
  });
});

test("a page can stay connected to the live hub", async () => {
  const response = await server.fetch("/api/live/socket", {
    headers: { upgrade: "websocket" },
  });
  expect(response.status).toBe(101);
});

test("unknown API addresses return a 404", async () => {
  const response = await server.fetch("/api/nope");
  expect(response.status).toBe(404);
});

test("the schedule wakes the photo sync", async () => {
  const result = await server.getWorker().scheduled({ cron: "*/10 * * * *" });
  expect(result.outcome).toBe("ok");
});

test.each([
  "/admin",
  "/api/admin/photos",
  "/api/admin/images/a",
  "/api/admin/spotify",
  "/api/admin/spotify/login",
  "/api/admin/spotify/callback?state=a&code=b",
])("%s is closed to anyone who isn't logged in", async (path) => {
  const response = await server.fetch(path);
  expect(response.status).toBe(403);
});

test("only my phone can change my focus", async () => {
  const send = (token: string) =>
    server.fetch("/api/focus", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "working" }),
    });
  const focus = async () => {
    const response = await server.fetch("/api/live");
    return (await response.json()) as object;
  };
  expect((await send("guess")).status).toBe(401);
  expect(await focus()).toMatchObject({ focus: null });
  expect((await send("made-up-token")).status).toBe(200);
  expect(await focus()).toMatchObject({ focus: "working" });
});
