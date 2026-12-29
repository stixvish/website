import type { Game, Games } from "../../shared/live";
import { explain } from "./service";
import { Source, type Checked } from "./source";
import { workStart } from "./work-hours";
import { readHistory, readScreen, readStore, type Played } from "./xbox";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const EVERY = MINUTE;
/**
 * some of Xbox's servers hand out old answers, about 1 in 4, that say i'm
 * offline while i'm playing. a game only ends early if the answer is newer than
 * the last time we saw it. otherwise it ends when nothing confirms it this long
 */
const DOUBT_FOR = 5 * MINUTE;
/** the list of past games changes slowly, so there's no need to ask often */
const HISTORY_EVERY = 30 * MINUTE;

interface Saved extends Checked {
  playing: boolean;
  /** the last time we were sure a game was on */
  seenAt: number;
  /** the current game, or the last one */
  game: Game | null;
  playedAt: number;
  historyAt: number;
}

/** what we know about something that was open. apps have no game */
interface Title {
  game: Game | null;
  learnedAt: number;
}

/** keeps track of what i'm playing */
export class GamesSource extends Source<Saved> {
  protected readonly service = "xbox";
  protected readonly savedAs = "games-1";
  protected readonly every = EVERY;
  protected readonly nothing: Saved = {
    playing: false,
    seenAt: 0,
    game: null,
    playedAt: 0,
    historyAt: 0,
    checkedAt: 0,
    nextCheck: 0,
    failures: 0,
  };

  protected canCheck() {
    return Boolean(this.env.XBOX_KEY);
  }

  /** what a page is allowed to know. never says when, or for how long */
  async current(): Promise<Games> {
    const { game, playing, seenAt, failures } = await this.saved();
    const now = Date.now();
    // decided here and not in a check, so it can't be late or missed
    if (workStart(now) !== null) return { status: "recent", game };
    if (failures > 1) return { status: "down", game };
    const isOn = playing && now < seenAt + DOUBT_FOR + EVERY;
    return { status: isOn ? "playing" : "recent", game };
  }

  protected async look(before: Saved): Promise<Saved> {
    const key = this.env.XBOX_KEY ?? "";
    const now = Date.now();
    const next = {
      ...before,
      checkedAt: now,
      nextCheck: now + EVERY,
      failures: 0,
    };

    // at work, we don't even ask what's on. what the card shows is frozen
    const start = workStart(now);
    if (start !== null) {
      const known = { ...next, playing: false };
      if (before.historyAt >= start) return known;
      return this.#catchUp(key, known, start);
    }

    const game = await this.#onScreen(key, before);
    if (game === "unsure") return next;
    if (game) {
      return { ...next, playing: true, seenAt: now, playedAt: now, game };
    }
    const stopped = { ...next, playing: false };
    if (now < before.historyAt + HISTORY_EVERY) return stopped;
    return this.#catchUp(key, stopped, now);
  }

  /** the game that's on, or null if there isn't one */
  async #onScreen(key: string, before: Saved): Promise<Game | null | "unsure"> {
    let screen = await readScreen(key);
    // the first look in a while has nothing to compare an old answer with
    const isFirst = Date.now() > before.checkedAt + DOUBT_FOR;
    if (screen.state === "off" && isFirst) {
      screen = await readScreen(key);
    }
    if (screen.state === "on") return this.#title(key, screen.titleId);
    const isOld = screen.lastSeen < before.seenAt - DOUBT_FOR;
    const isRecent = Date.now() < before.seenAt + DOUBT_FOR;
    return before.playing && isOld && isRecent ? "unsure" : null;
  }

  /** finds games played while nobody was on the site to make us check */
  async #catchUp(key: string, saved: Saved, before: number): Promise<Saved> {
    let last: Played | undefined;
    try {
      last = (await readHistory(key)).find(({ playedAt }) => playedAt < before);
    } catch (error) {
      // only makes the card less fresh, so it isn't worth calling xbox down
      console.error("xbox history failed:", explain(error));
    }
    const next = { ...saved, historyAt: Date.now() };
    if (!last || last.playedAt <= saved.playedAt) return next;
    const game =
      (await this.#title(key, last.titleId, last)) ?? fromHistory(last);
    return { ...next, game, playedAt: last.playedAt };
  }

  /** returns null for an app, or a game that's hidden on my profile */
  async #title(key: string, titleId: string, played?: Played) {
    const name = `xbox-title:${titleId}`;
    const known = await this.storage.get<Title>(name);
    if (known && Date.now() < known.learnedAt + DAY) return known.game;

    const store = await readStore(titleId);
    let game: Game | null = null;
    if (store?.isGame) game = store.game;
    // the store doesn't have some older games, but my own list does
    if (!store) {
      const mine =
        played ??
        (await readHistory(key)).find((past) => past.titleId === titleId);
      game = mine ? fromHistory(mine) : null;
    }
    const title: Title = { game, learnedAt: Date.now() };
    await this.storage.put(name, title);
    return game;
  }
}

function fromHistory({ name, art }: Played): Game {
  return { title: name, art, url: null, platform: "xbox" };
}
