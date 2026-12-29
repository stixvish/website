import * as z from "zod";
import type { Song } from "../../shared/live";

const ACCOUNTS = "https://accounts.spotify.com";
const API = "https://api.spotify.com/v1/me/player";
/** only lets us look, never control what's playing */
const PERMISSIONS = "user-read-playback-state user-read-recently-played";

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
  song: Song | null;
  position: number;
  length: number;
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
const track = z.object({
  type: z.literal("track"),
  name: z.string(),
  duration_ms: z.number(),
  // a file from my own computer has no page on Spotify
  external_urls: z.object({ spotify: https.optional() }),
  artists: z.array(z.object({ name: z.string() })),
  album: z.object({
    name: z.string(),
    images: z.array(z.object({ url: https, width: z.number().nullable() })),
  }),
});
const player = z.object({
  is_playing: z.boolean(),
  progress_ms: z.number().nullable(),
  item: z.preprocess(songOnly, track.nullable()),
  device: z.object({ is_private_session: z.boolean() }),
});
// anything else, like a podcast, has a different shape and counts as nothing
function songOnly(item: unknown) {
  const isSong = z.object({ type: z.literal("track") }).safeParse(item).success;
  return isSong ? item : null;
}
const history = z.object({ items: z.array(z.object({ track })) });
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
  const response = await ask(access, "");
  if (response.status === 204) return null;
  const now = await read(response, player);
  const song = now.item && toSong(now.item);
  return {
    playing: now.is_playing && song !== null,
    hidden: now.device.is_private_session,
    song,
    position: now.progress_ms ?? 0,
    length: now.item?.duration_ms ?? 0,
  };
}

export async function readLastSong(access: string): Promise<Song | null> {
  const response = await ask(access, "/recently-played?limit=1");
  const { items } = await read(response, history);
  return items[0] ? toSong(items[0].track) : null;
}

function toSong(item: z.infer<typeof track>): Song | null {
  const url = item.external_urls.spotify;
  if (!url) return null;
  // the smallest that still looks sharp. they come largest first
  const art =
    item.album.images.findLast(({ width }) => (width ?? 0) >= 300) ??
    item.album.images[0];
  return {
    title: item.name,
    artists: item.artists.map(({ name }) => name),
    album: item.album.name,
    art: art?.url ?? null,
    url,
  };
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
