import type { Music, Song } from "../../shared/live";
import {
  addDetails,
  finishLogin,
  loginPage,
  readLastSong,
  readPlayer,
  refreshTokens,
  SpotifyError,
  type App,
  type Found,
  type Tokens,
} from "./spotify";

const SECOND = 1000;
const DAY = 24 * 60 * 60 * SECOND;
/** how often to check while someone is on the site */
const EVERY = 30 * SECOND;
/** a song counts as playing for this long after we last saw it */
const FRESH_FOR = 60 * SECOND;
/** a playlist's picture stops working within a day, so we get it again */
const DETAILS_LAST = 60 * 60 * SECOND;
/** Spotify ends every login after 180 days, and using it doesn't extend that */
const LOGIN_LASTS = 180 * DAY;
/** change this when `Saved` changes, so old data isn't read as the new kind */
const SAVED = "music-2";
/** how long I have to finish logging in */
const LOGIN_WINDOW = 10 * 60 * SECOND;

interface Login {
  access: string;
  refresh: string;
  expiresAt: number;
  since: number;
}

interface LoginAttempt {
  state: string;
  redirect: string;
  startedAt: number;
}

interface Saved {
  playing: boolean;
  song: Song | null;
  /** which song and playlist we've already looked up */
  described: string | null;
  describedAt: number;
  position: number;
  length: number;
  checkedAt: number;
  nextCheck: number;
  /** in a row. one can be bad luck, so it takes two to call it down */
  failures: number;
}

const nothing: Saved = {
  playing: false,
  song: null,
  described: null,
  describedAt: 0,
  position: 0,
  length: 0,
  checkedAt: 0,
  nextCheck: 0,
  failures: 0,
};

/** keeps track of what i'm listening to. the live hub owns the only one */
export class MusicSource {
  #checking: Promise<void> | null = null;

  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly env: Env,
  ) {}

  /** when to check next, or null if there's no login to check with */
  async nextCheck() {
    if (!this.#app || !(await this.#login())) return null;
    return (await this.#saved()).nextCheck;
  }

  /** what a page is allowed to know */
  async current(): Promise<Music> {
    const saved = await this.#saved();
    const lostLogin = saved.checkedAt > 0 && !(await this.#login());
    if (lostLogin || saved.failures > 1) {
      return { status: "down", song: saved.song, progress: null };
    }
    if (!saved.playing || Date.now() > saved.checkedAt + FRESH_FOR) {
      return { status: "recent", song: saved.song, progress: null };
    }
    const { song, position, length, checkedAt } = saved;
    return {
      status: "playing",
      song,
      progress: { position, length, checkedAt },
    };
  }

  /** asks Spotify what's playing, unless we asked a moment ago */
  async checkIfDue() {
    const next = await this.nextCheck();
    if (next === null || Date.now() < next) return;
    // everyone who arrives during a check waits for the same one
    this.#checking ??= this.#check().finally(() => {
      this.#checking = null;
    });
    await this.#checking;
  }

  /** returns the address to log in at */
  async startLogin(redirect: string) {
    if (!this.#app) return null;
    const state = crypto.randomUUID();
    const attempt: LoginAttempt = { state, redirect, startedAt: Date.now() };
    await this.storage.put("spotifyAttempt", attempt);
    return loginPage(this.#app, redirect, state);
  }

  async finishLogin(state: string, code: string) {
    const attempt = await this.storage.get<LoginAttempt>("spotifyAttempt");
    if (!this.#app || !attempt || attempt.state !== state) return false;
    // each attempt only works once
    await this.storage.delete("spotifyAttempt");
    if (Date.now() > attempt.startedAt + LOGIN_WINDOW) return false;
    try {
      const tokens = await finishLogin(this.#app, attempt.redirect, code);
      if (!tokens.refresh) return false;
      await this.#keep(tokens, tokens.refresh, Date.now());
    } catch (error) {
      console.error("spotify login failed:", explain(error));
      return false;
    }
    const saved = await this.#saved();
    await this.#save({ ...saved, nextCheck: 0, failures: 0 });
    return true;
  }

  async loginStatus() {
    const login = await this.#login();
    return {
      available: this.#app !== null,
      endsAt: login ? login.since + LOGIN_LASTS : null,
    };
  }

  async #check() {
    const saved = await this.#saved();
    try {
      await this.#save(await this.#withLogin((access) => look(access, saved)));
    } catch (error) {
      console.error("spotify check failed:", explain(error));
      const failures = saved.failures + 1;
      // waits longer each time, up to about 8 minutes
      const backoff = EVERY * 2 ** Math.min(failures - 1, 4);
      const wait = error instanceof SpotifyError ? error.wait : 0;
      await this.#save({
        ...saved,
        failures,
        nextCheck: Date.now() + Math.max(backoff, wait),
      });
    }
  }

  async #withLogin<Result>(job: (access: string) => Promise<Result>) {
    const login = await this.#login();
    if (!this.#app || !login) throw new SpotifyError("not logged in", "login");
    if (Date.now() < login.expiresAt - 60 * SECOND) {
      try {
        return await job(login.access);
      } catch (error) {
        if (!needsLogin(error)) throw error;
        // it can stop working early, so a new one is worth a try
      }
    }
    return job(await this.#refresh(this.#app, login));
  }

  async #refresh(app: App, login: Login) {
    try {
      const tokens = await refreshTokens(app, login.refresh);
      // Spotify sometimes replaces this one, and then the old one stops working
      await this.#keep(tokens, tokens.refresh ?? login.refresh, login.since);
      return tokens.access;
    } catch (error) {
      if (needsLogin(error)) await this.#forget(login);
      throw error;
    }
  }

  /** forgets a login that ended, unless i've logged in again since */
  async #forget(ended: Login) {
    const login = await this.#login();
    if (login?.refresh === ended.refresh) await this.storage.delete("spotify");
  }

  get #app(): App | null {
    const { SPOTIFY_ID: id, SPOTIFY_SECRET: secret } = this.env;
    return id && secret ? { id, secret } : null;
  }

  #login() {
    return this.storage.get<Login>("spotify");
  }

  #keep({ access, expiresAt }: Tokens, refresh: string, since: number) {
    const login: Login = { access, refresh, expiresAt, since };
    return this.storage.put("spotify", login);
  }

  async #saved() {
    return (await this.storage.get<Saved>(SAVED)) ?? nothing;
  }

  #save(saved: Saved) {
    return this.storage.put(SAVED, saved);
  }
}

async function look(access: string, before: Saved): Promise<Saved> {
  const playback = await readPlayer(access);
  const checkedAt = Date.now();
  const after = { ...before, checkedAt, failures: 0 };
  const soon = checkedAt + EVERY;

  // the song from before the private session is still fine to show
  if (playback?.hidden) return { ...after, playing: false, nextCheck: soon };

  const found = playback?.found ?? (await readLastSong(access));
  const details = found && (await describe(access, found, before));
  const next = { ...after, ...details };
  // checks again just after a song ends, so the next one shows up quickly
  const left = playback?.playing
    ? Math.max(playback.length - playback.position, 0) + 3 * SECOND
    : EVERY;
  return {
    ...next,
    playing: playback?.playing ?? false,
    position: playback?.position ?? 0,
    length: playback?.length ?? 0,
    nextCheck: checkedAt + Math.max(Math.min(EVERY, left), details?.wait ?? 0),
  };
}

/** looks up the pictures and playlist for a new song, then once an hour */
async function describe(access: string, found: Found, before: Saved) {
  const key = [found.song.url, found.playlistId].join(" ");
  const now = Date.now();
  if (before.described === key && now < before.describedAt + DETAILS_LAST) {
    return { song: before.song };
  }
  try {
    const song = await addDetails(access, found);
    return { song, described: key, describedAt: now };
  } catch (error) {
    // the song still shows without them, and the next check tries again
    console.error("spotify details failed:", explain(error));
    const wait = error instanceof SpotifyError ? error.wait : 0;
    return { song: found.song, described: null, wait };
  }
}

function needsLogin(error: unknown) {
  return error instanceof SpotifyError && error.reason === "login";
}

/** our own messages are safe to log. others could include a token */
function explain(error: unknown) {
  if (error instanceof SpotifyError) return error.message;
  return error instanceof Error ? error.name : "unknown error";
}
