import * as z from "zod";
import type { Song } from "../../shared/live";

const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1";
/** only lets us look, never control what's playing */
const PERMISSIONS = "user-read-playback-state user-read-recently-played";

/** what every ID looks like, so nothing odd ends up in an address */
const ID = /^[A-Za-z0-9]+$/;

export interface App {
  id: string;
  secret: string;
}

export interface Tokens {
  access: string;
  /** missing when Spotify wants us to keep using the one we have */
  refresh?: string;
  expiresAt: number;
}

export interface Playback {
  playing: boolean;
  /** in a private session, which means nothing about it can be shown */
  hidden: boolean;
  found: Found | null;
  position: number;
  length: number;
}

/** a song, and what we need to look up the rest about it */
export interface Found {
  song: Song;
  artistIds: string[];
  playlistId: string | null;
}

/** our own messages, so they're safe to log */
export class SpotifyError extends Error {
  constructor(
    message: string,
    /** only a new login fixes "login". everything else can be tried again */
    readonly reason: "login" | "other" = "other",
    /** how long Spotify asked us to wait, in milliseconds */
    readonly wait = 0,
  ) {
    super(message);
  }
}

const https = z.url({ protocol: /^https$/ });
const images = z.array(z.object({ url: https, width: z.number().nullable() }));
const links = z.object({ spotify: https.optional() });
const track = z.object({
  type: z.literal("track"),
  name: z.string(),
  duration_ms: z.number(),
  // a file from my own computer has no page on Spotify
  external_urls: links,
  artists: z.array(
    z.object({
      id: z.string().nullable(),
      name: z.string(),
      external_urls: links,
    }),
  ),
  album: z.object({ name: z.string(), images }),
});
/** where the song is being played from, like a playlist or an album */
const context = z.object({ type: z.string(), uri: z.string() }).nullish();
const player = z.object({
  is_playing: z.boolean(),
  progress_ms: z.number().nullable(),
  item: z.preprocess(songOnly, track.nullable()),
  context,
  device: z.object({ is_private_session: z.boolean() }),
});
// anything else, like a podcast, has a different shape and counts as nothing
function songOnly(item: unknown) {
  const isSong = z.object({ type: z.literal("track") }).safeParse(item).success;
  return isSong ? item : null;
}
const history = z.object({ items: z.array(z.object({ track, context })) });
const artists = z.object({
  artists: z.array(z.object({ id: z.string(), images }).nullable()),
});
const playlist = z.object({
  name: z.string(),
  public: z.boolean().nullable(),
  external_urls: links,
  images: images.nullish(),
});
const tokens = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  expires_in: z.number(),
});

// only the reasons we know, so nothing unexpected ends up in the logs
const refusal = z.object({
  error: z.enum([
    "invalid_client",
    "invalid_grant",
    "invalid_request",
    "unauthorized_client",
  ]),
});

/** where to send me to log in. `state` proves the answer is to our question */
export function loginPage(app: App, redirect: string, state: string) {
  const query = new URLSearchParams({
    client_id: app.id,
    response_type: "code",
    redirect_uri: redirect,
    scope: PERMISSIONS,
    state,
  });
  return `${ACCOUNTS}/authorize?${query}`;
}

export function finishLogin(app: App, redirect: string, code: string) {
  return requestTokens(app, {
    grant_type: "authorization_code",
    redirect_uri: redirect,
    code,
  });
}

/** an access token only lasts an hour. this gets the next one */
export function refreshTokens(app: App, refresh: string) {
  return requestTokens(app, {
    grant_type: "refresh_token",
    refresh_token: refresh,
  });
}

async function requestTokens(
  app: App,
  body: Record<string, string>,
): Promise<Tokens> {
  const response = await send(`${ACCOUNTS}/api/token`, {
    method: "POST",
    headers: { authorization: `Basic ${btoa(`${app.id}:${app.secret}`)}` },
    body: new URLSearchParams(body),
  });
  if (response.status === 400 || response.status === 401) {
    const answer = refusal.safeParse(await response.json().catch(() => null));
    const reason = answer.data?.error;
    throw new SpotifyError(
      `spotify refused the login: ${reason ?? "unknown reason"}`,
      // "invalid_client" means the app's ID or secret is wrong, and logging in
      // again wouldn't fix that
      reason === "invalid_grant" ? "login" : "other",
    );
  }
  const answer = await read(response, tokens);
  return {
    access: answer.access_token,
    refresh: answer.refresh_token,
    expiresAt: Date.now() + answer.expires_in * 1000,
  };
}

/** null when nothing is open */
export async function readPlayer(access: string): Promise<Playback | null> {
  const response = await ask(access, "/me/player");
  if (response.status === 204) return null;
  const now = await read(response, player);
  const found = now.item && toSong(now.item, now.context);
  return {
    playing: now.is_playing && found !== null,
    hidden: now.device.is_private_session,
    found,
    position: now.progress_ms ?? 0,
    length: now.item?.duration_ms ?? 0,
  };
}

export async function readLastSong(access: string): Promise<Found | null> {
  const response = await ask(access, "/me/player/recently-played?limit=1");
  const { items } = await read(response, history);
  return items[0] ? toSong(items[0].track, items[0].context) : null;
}

/** adds the artists' pictures and the playlist, which take extra questions */
export async function addDetails(access: string, found: Found): Promise<Song> {
  const { song, artistIds, playlistId } = found;
  const [pictures, playlist] = await Promise.all([
    readPictures(access, artistIds),
    readPlaylist(access, playlistId),
  ]);
  return {
    ...song,
    artists: song.artists.map((artist, index) => ({
      ...artist,
      picture: pictures.get(artistIds[index] ?? "") ?? null,
    })),
    playlist,
  };
}

async function readPictures(access: string, ids: string[]) {
  const known = ids.filter((id) => ID.test(id)).slice(0, 50);
  if (known.length === 0) return new Map<string, string | null>();
  const response = await ask(access, `/artists?ids=${known.join(",")}`);
  const answer = await read(response, artists);
  return new Map(
    answer.artists
      .filter((artist) => artist !== null)
      .map((artist) => [artist.id, pickImage(artist.images, 160)]),
  );
}

async function readPlaylist(access: string, id: string | null) {
  if (!id) return null;
  const response = await ask(
    access,
    `/playlists/${id}?fields=name,public,external_urls,images`,
  );
  // Spotify keeps some to itself, including many of the ones it makes
  if (response.status === 403 || response.status === 404) return null;
  const answer = await read(response, playlist);
  const url = answer.external_urls.spotify;
  if (!answer.public || !url) return null;
  const picture = pickImage(answer.images ?? [], 160);
  return { name: answer.name, url, picture };
}

function toSong(
  item: z.infer<typeof track>,
  from: z.infer<typeof context>,
): Found | null {
  const url = item.external_urls.spotify;
  if (!url) return null;
  const playlistId = from?.type === "playlist" && from.uri.split(":").at(-1);
  return {
    song: {
      title: item.name,
      artists: item.artists.map(({ name, external_urls }) => ({
        name,
        url: external_urls.spotify ?? null,
        picture: null,
      })),
      album: item.album.name,
      art: pickImage(item.album.images, 300),
      url,
      playlist: null,
    },
    artistIds: item.artists.map(({ id }) => id ?? ""),
    playlistId: playlistId && ID.test(playlistId) ? playlistId : null,
  };
}

/** the smallest that's still wide enough. they come largest first */
function pickImage(all: z.infer<typeof images>, wide: number) {
  const image = all.findLast(({ width }) => (width ?? 0) >= wide) ?? all[0];
  return image?.url ?? null;
}

function ask(access: string, path: string) {
  return send(API + path, { headers: { authorization: `Bearer ${access}` } });
}

async function send(url: string, options: RequestInit) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(5000),
  }).catch(() => {
    throw new SpotifyError("couldn't reach spotify");
  });
  if (response.status === 429) {
    const seconds = Number(response.headers.get("retry-after")) || 60;
    throw new SpotifyError(
      "spotify asked us to slow down",
      "other",
      seconds * 1000,
    );
  }
  return response;
}

async function read<Schema extends z.ZodType>(
  response: Response,
  schema: Schema,
): Promise<z.infer<Schema>> {
  if (response.status === 401) {
    throw new SpotifyError("spotify didn't accept the login", "login");
  }
  if (!response.ok) {
    throw new SpotifyError(`spotify answered ${response.status}`);
  }
  const answer = schema.safeParse(await response.json().catch(() => null));
  if (!answer.success) {
    throw new SpotifyError("spotify's answer wasn't in the shape we expected");
  }
  return answer.data;
}
