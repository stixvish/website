/** what the live hub sends to every open page */
export interface LiveState {
  /** the server's clock, because a visitor's could be wrong */
  now: number;
  music: Music;
  games: Games;
  coding: Coding;
  /** null when my phone hasn't said anything in a while */
  focus: FocusStatus | null;
}

/** all the site ever learns. the names of my Focus modes stay on my phone */
export const focusStatuses = ["free", "working", "busy"] as const;
export type FocusStatus = (typeof focusStatuses)[number];

export interface Coding {
  /** "down" means we can't reach WakaTime, so the numbers may be old */
  status: "coding" | "recent" | "down";
  /** the last 7 days, including today. null until we've asked once */
  week: { seconds: number; languages: Language[] } | null;
}

export interface Language {
  name: string;
  seconds: number;
}

export interface Games {
  /** "down" means we can't reach Xbox, so the game is the last one we saw */
  status: "playing" | "recent" | "down";
  game: Game | null;
}

export interface Game {
  title: string;
  art: string | null;
  url: string | null;
  platform: "xbox";
}

export interface Music {
  /** "down" means we can't reach Spotify, so the song is the last one we saw */
  status: "playing" | "recent" | "down";
  song: Song | null;
  progress: Progress | null;
}

export interface Song {
  title: string;
  artists: Artist[];
  album: string;
  art: string | null;
  url: string;
  /** only a public one, because a private one's name is nobody's business */
  playlist: Playlist | null;
}

export interface Playlist {
  name: string;
  url: string;
  /** Spotify's address for this only works for a few hours */
  picture: string | null;
}

export interface Artist {
  name: string;
  url: string | null;
  picture: string | null;
}

/** all in milliseconds. pages use this to move a progress bar between checks */
export interface Progress {
  position: number;
  length: number;
  checkedAt: number;
}
