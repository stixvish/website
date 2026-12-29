/** what the live hub sends to every open page */
export interface LiveState {
  /** the server's clock, because a visitor's could be wrong */
  now: number;
  music: Music;
}

export interface Music {
  /** "down" means we can't reach Spotify, so the song is the last one we saw */
  status: "playing" | "recent" | "down";
  song: Song | null;
  progress: Progress | null;
}

export interface Song {
  title: string;
  artists: string[];
  album: string;
  art: string | null;
  url: string;
}

/** all in milliseconds. pages use this to move a progress bar between checks */
export interface Progress {
  position: number;
  length: number;
  checkedAt: number;
}
