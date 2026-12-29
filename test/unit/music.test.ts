import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import {
  afterEach,
  beforeEach,
  expect,
  test,
  vi,
  type MockInstance,
} from "vitest";
import type { LiveState } from "../../src/shared/live";
import { FakeSpotify, fakePlayer, fakeTrack } from "../fakes/spotify";

const REDIRECT = "https://example.com/callback";
const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const DAY = 24 * HOUR;

let spotify: FakeSpotify;
let errors: MockInstance<typeof console.error>;
let hub: ReturnType<typeof exports.LiveHub.getByName>;

const later = (time: number) => vi.setSystemTime(Date.now() + time);
const music = async () => (await hub.getState()).music;
const title = async () => (await music()).song?.title;

async function logIn(code = "good-code") {
  const page = new URL((await hub.startSpotifyLogin(REDIRECT)) ?? "");
  return hub.finishSpotifyLogin(page.searchParams.get("state") ?? "", code);
}

/** opens a page and collects everything the hub sends it */
async function openPage() {
  const response = await hub.fetch("https://example.com/", {
    headers: { upgrade: "websocket" },
  });
  const socket = response.webSocket;
  if (!socket) throw new Error("the hub didn't open a connection");
  const received: LiveState[] = [];
  socket.addEventListener("message", ({ data }) => {
    received.push(JSON.parse(String(data)));
  });
  socket.accept();
  await vi.waitFor(() => expect(received).toHaveLength(1));
  return { socket, received };
}

const alarm = () => runInDurableObject(hub, (_, ctx) => ctx.storage.getAlarm());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  errors = vi.spyOn(console, "error").mockReturnValue();
  env.SPOTIFY_ID = "made-up-id";
  env.SPOTIFY_SECRET = "made-up-secret";
  spotify = new FakeSpotify();
  // a new hub for each test, so nothing carries over
  hub = exports.LiveHub.getByName(crypto.randomUUID());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("shows nothing and asks nothing before i log in", async () => {
  expect(await music()).toEqual({
    status: "recent",
    song: null,
    progress: null,
  });
  expect(spotify.requests).toEqual([]);
});

test("shows the song that's playing, and only what a card needs", async () => {
  spotify.player = fakePlayer("new-song");
  await logIn();
  expect(await music()).toEqual({
    status: "playing",
    song: {
      title: "new-song",
      artists: [
        {
          name: "the made ups",
          url: "https://open.spotify.com/artist/artist1",
          picture: "https://i.scdn.co/image/artist-160",
        },
        { name: "nobody", url: null, picture: null },
      ],
      album: "not an album",
      art: "https://i.scdn.co/image/300",
      url: "https://open.spotify.com/track/new-song",
      playlist: null,
    },
    progress: { position: 50_000, length: 200_000, checkedAt: Date.now() },
  });
});

test.each([
  ["nothing is open", null, "older-song"],
  ["it's paused", fakePlayer("paused", { is_playing: false }), "paused"],
  [
    "it's a podcast",
    fakePlayer("", { item: { type: "episode", name: "a podcast" } }),
    "older-song",
  ],
  [
    "it's a file from my computer",
    fakePlayer("", { item: fakeTrack("my file", { external_urls: {} }) }),
    "older-song",
  ],
])("shows the last song when %s", async (_, player, expected) => {
  spotify.player = player;
  await logIn();
  expect(await music()).toMatchObject({
    status: "recent",
    song: { title: expected },
    progress: null,
  });
});

const from = (type: string, id = "abc123") => ({
  context: { type, uri: `spotify:${type}:${id}` },
});

test("links the playlist it's playing from", async () => {
  spotify.player = fakePlayer("song", from("playlist"));
  await logIn();
  expect((await music()).song?.playlist).toEqual({
    name: "good songs",
    url: "https://open.spotify.com/v1/playlists/abc123",
    picture: "https://i.scdn.co/image/playlist",
  });
});

test("gets the playlist's picture again before it stops working", async () => {
  spotify.player = fakePlayer("song", from("playlist"));
  await logIn();
  const picture = async () => (await music()).song?.playlist?.picture;
  const images = [{ url: "https://i.scdn.co/image/newer", width: 300 }];
  spotify.playlist = { name: "good songs", public: true, images };
  later(59 * 60 * SECOND);
  expect(await picture()).toBe("https://i.scdn.co/image/playlist");
  later(60 * SECOND);
  expect(await picture()).toBe("https://i.scdn.co/image/newer");
});

test("shows a playlist that has no picture", async () => {
  spotify.playlist = { name: "empty", public: true, images: null };
  spotify.player = fakePlayer("song", from("playlist"));
  await logIn();
  expect((await music()).song?.playlist).toMatchObject({
    name: "empty",
    picture: null,
  });
});

test.each([
  ["private", { name: "secret plans", public: false }],
  ["not clearly public", { name: "secret plans", public: null }],
])("never names a playlist that's %s", async (_, playlist) => {
  spotify.playlist = playlist;
  spotify.player = fakePlayer("song", from("playlist"));
  await logIn();
  expect(await music()).toMatchObject({
    status: "playing",
    song: { title: "song", playlist: null },
  });
  expect(JSON.stringify(await hub.getState())).not.toContain("secret");
});

test("shows no playlist for an album, or an ID that looks wrong", async () => {
  for (const context of [from("album"), from("playlist", "../me")]) {
    spotify.requests = [];
    spotify.player = fakePlayer(crypto.randomUUID(), context);
    await logIn();
    expect((await music()).song?.playlist).toBeNull();
    expect(spotify.requests.join()).not.toContain("/playlists/");
  }
});

test("still shows the song when spotify won't share the playlist", async () => {
  spotify.brokenDetails = new Response(null, { status: 404 });
  spotify.player = fakePlayer("song", from("playlist"));
  await logIn();
  expect(await music()).toMatchObject({
    status: "playing",
    song: { title: "song", playlist: null },
  });
});

test("tries again for the pictures if they didn't load", async () => {
  spotify.brokenDetails = new Response(null, { status: 500 });
  spotify.player = fakePlayer("song");
  await logIn();
  const picture = async () => (await music()).song?.artists[0]?.picture;
  expect(await title()).toBe("song");
  expect(await picture()).toBeNull();
  spotify.brokenDetails = null;
  later(30 * SECOND);
  expect(await picture()).toBe("https://i.scdn.co/image/artist-160");
});

test("never shows a private session", async () => {
  spotify.player = fakePlayer("before");
  await logIn();
  later(30 * SECOND);
  spotify.lastPlayed = "private-song";
  spotify.player = fakePlayer("private-song", {
    device: { is_private_session: true },
  });
  expect(await music()).toMatchObject({
    status: "recent",
    song: { title: "before" },
  });
});

test("asks spotify once, however many people visit", async () => {
  await logIn();
  later(30 * SECOND);
  spotify.requests = [];
  spotify.player = fakePlayer("new-song");
  const once = ["/v1/me/player", "/v1/artists"];
  await Promise.all([music(), music(), music()]);
  later(29 * SECOND);
  await music();
  expect(spotify.requests).toEqual(once);
  later(1 * SECOND);
  await music();
  // it's the same song, so there's nothing new to look up about it
  expect(spotify.requests).toEqual([...once, "/v1/me/player"]);
});

test("checks again just after a song ends", async () => {
  spotify.player = fakePlayer("ending", { progress_ms: 190_000 });
  await logIn();
  spotify.player = fakePlayer("next");
  later(12 * SECOND);
  expect(await title()).toBe("ending");
  later(1 * SECOND);
  expect(await title()).toBe("next");
});

test("one failure changes nothing, and two say spotify is down", async () => {
  spotify.player = fakePlayer("song");
  await logIn();
  spotify.broken = new Response("oops", { status: 500 });
  later(30 * SECOND);
  expect((await music()).status).toBe("playing");
  later(30 * SECOND);
  expect(await music()).toMatchObject({
    status: "down",
    song: { title: "song" },
  });
  // waits a minute this time
  spotify.broken = null;
  later(59 * SECOND);
  expect((await music()).status).toBe("down");
  later(1 * SECOND);
  expect((await music()).status).toBe("playing");
});

test("an answer in the wrong shape counts as a failure", async () => {
  spotify.player = fakePlayer("song");
  await logIn();
  spotify.player = fakePlayer("", { item: { type: "track", nope: true } });
  later(30 * SECOND);
  await music();
  later(30 * SECOND);
  expect(await music()).toMatchObject({
    status: "down",
    song: { title: "song" },
  });
});

test("waits as long as spotify asks", async () => {
  await logIn();
  spotify.broken = new Response(null, {
    status: 429,
    headers: { "retry-after": "600" },
  });
  later(30 * SECOND);
  await music();
  spotify.requests = [];
  later(599 * SECOND);
  await music();
  expect(spotify.requests).toEqual([]);
  later(1 * SECOND);
  await music();
  expect(spotify.requests).toHaveLength(1);
});

test("gets a new access token when the old one runs out", async () => {
  spotify.player = fakePlayer("song");
  await logIn();
  later(HOUR);
  expect((await music()).status).toBe("playing");
  later(HOUR);
  expect((await music()).status).toBe("playing");
  expect(spotify.forms.slice(1)).toEqual([
    { grant_type: "refresh_token", refresh_token: "refresh-1" },
    { grant_type: "refresh_token", refresh_token: "refresh-1" },
  ]);
});

test("switches to a new refresh token when spotify sends one", async () => {
  spotify.replaces = true;
  await logIn();
  later(HOUR);
  await music();
  later(HOUR);
  await music();
  expect(spotify.forms.at(-1)?.refresh_token).toBe("refresh-2");
});

test("gets a new access token if the old one stops working early", async () => {
  spotify.player = fakePlayer("song");
  await logIn();
  spotify.tokens = 5;
  later(30 * SECOND);
  expect((await music()).status).toBe("playing");
});

test("says so when the login ends, and works after logging in again", async () => {
  spotify.player = fakePlayer("song");
  await logIn();
  spotify.refuses = "invalid_grant";
  later(180 * DAY);
  expect(await music()).toMatchObject({
    status: "down",
    song: { title: "song" },
  });
  expect((await hub.spotifyStatus()).endsAt).toBeNull();
  spotify.refuses = null;
  expect(await logIn()).toBe(true);
  expect((await music()).status).toBe("playing");
});

test("keeps the login when only the app's secret is wrong", async () => {
  await logIn();
  spotify.refuses = "invalid_client";
  later(HOUR);
  await music();
  expect((await hub.spotifyStatus()).endsAt).not.toBeNull();
  expect(errors.mock.lastCall?.join(" ")).toContain("invalid_client");
});

test("knows when the login ends, and refreshing doesn't move it", async () => {
  await logIn();
  const { endsAt } = await hub.spotifyStatus();
  expect(endsAt).toBe(Date.now() + 180 * DAY);
  later(HOUR);
  await music();
  expect((await hub.spotifyStatus()).endsAt).toBe(endsAt);
});

test("a login only works with our own state, once, and for 10 minutes", async () => {
  const start = async () =>
    new URL((await hub.startSpotifyLogin(REDIRECT)) ?? "").searchParams.get(
      "state",
    ) ?? "";
  await start();
  expect(await hub.finishSpotifyLogin("guess", "code")).toBe(false);
  const state = await start();
  later(11 * 60 * SECOND);
  expect(await hub.finishSpotifyLogin(state, "code")).toBe(false);
  const again = await start();
  expect(await hub.finishSpotifyLogin(again, "code")).toBe(true);
  expect(await hub.finishSpotifyLogin(again, "code")).toBe(false);
});

test("sends changes to every open page", async () => {
  spotify.player = fakePlayer("first");
  await logIn();
  const pages = [await openPage(), await openPage()];
  spotify.player = fakePlayer("second");
  later(30 * SECOND);
  const next = Date.now() + 30 * SECOND;
  expect(await runDurableObjectAlarm(hub)).toBe(true);
  for (const { received } of pages) {
    await vi.waitFor(() =>
      expect(received.map((state) => state.music.song?.title)).toEqual([
        "first",
        "second",
      ]),
    );
  }
  expect(await alarm()).toBe(next);
});

test("stops checking when nobody is on the site", async () => {
  await logIn();
  const { socket } = await openPage();
  socket.close();
  await vi.waitFor(() =>
    runInDurableObject(hub, (_, ctx) =>
      expect(ctx.getWebSockets()).toHaveLength(0),
    ),
  );
  spotify.requests = [];
  later(30 * SECOND);
  await runDurableObjectAlarm(hub);
  expect(spotify.requests).toEqual([]);
  expect(await alarm()).toBeNull();
});

test("doesn't say a song is playing if we haven't looked in a while", async () => {
  spotify.player = fakePlayer("song");
  await logIn();
  spotify.broken = new Response(null, { status: 500 });
  later(61 * SECOND);
  expect((await music()).status).toBe("recent");
});

test("never logs or sends a token, my secret or my devices", async () => {
  spotify.player = fakePlayer("song");
  await logIn();
  const sent = JSON.stringify(await hub.getState());
  spotify.refuses = "invalid_grant";
  later(HOUR);
  await music();
  const logged = JSON.stringify(errors.mock.calls);
  expect(logged).toContain("spotify");
  expect(sent + logged).not.toMatch(/access-|refresh-|made-up|speaker/);
});
