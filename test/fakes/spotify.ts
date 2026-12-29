import { vi } from "vitest";

// a pretend Spotify. every song, ID and token in here is made up

export function fakeTrack(name: string, changes: object = {}) {
  return {
    type: "track",
    name,
    duration_ms: 200_000,
    external_urls: { spotify: `https://open.spotify.com/track/${name}` },
    artists: [{ name: "the made ups" }, { name: "nobody" }],
    album: {
      name: "not an album",
      images: [640, 300, 64].map((width) => ({
        url: `https://i.scdn.co/image/${width}`,
        width,
      })),
    },
    ...changes,
  };
}

export function fakePlayer(name: string, changes: object = {}) {
  return {
    is_playing: true,
    progress_ms: 50_000,
    item: fakeTrack(name),
    device: { is_private_session: false, name: "my secret speaker" },
    ...changes,
  };
}

/** answers like Spotify would. change its fields to change what it says */
export class FakeSpotify {
  /** what's playing. null means nothing is open */
  player: unknown = null;
  lastPlayed: string | null = "older-song";
  /** answers every question about music with this instead */
  broken: Response | null = null;
  /** what the login page says when it refuses */
  refuses: string | null = null;
  /** gives out a new refresh token each time */
  replaces = false;
  /** the access token that works. each login or refresh makes the next one */
  tokens = 0;
  requests: string[] = [];
  forms: Record<string, string>[] = [];

  constructor() {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      this.requests.push(url.pathname);
      const headers = new Headers(init?.headers);
      if (url.pathname === "/api/token") {
        return this.#login(new URLSearchParams(String(init?.body)));
      }
      if (this.broken) return this.broken.clone();
      if (headers.get("authorization") !== `Bearer access-${this.tokens}`) {
        return new Response(null, { status: 401 });
      }
      if (url.pathname.endsWith("/recently-played")) {
        const track = this.lastPlayed && fakeTrack(this.lastPlayed);
        return Response.json({ items: track ? [{ track }] : [] });
      }
      return this.player
        ? Response.json(this.player)
        : new Response(null, { status: 204 });
    });
  }

  #login(form: URLSearchParams) {
    this.forms.push(Object.fromEntries(form));
    if (this.refuses) {
      return Response.json({ error: this.refuses }, { status: 400 });
    }
    this.tokens++;
    const first = form.get("grant_type") === "authorization_code";
    return Response.json({
      access_token: `access-${this.tokens}`,
      expires_in: 3600,
      ...(first || this.replaces
        ? { refresh_token: `refresh-${this.tokens}` }
        : {}),
    });
  }
}
