import { DurableObject } from "cloudflare:workers";
import type { FocusStatus, LiveState } from "../../shared/live";
import { CodingSource } from "./coding";
import { Focus } from "./focus";
import { GamesSource } from "./games";
import { MusicSource } from "./music";

/** how long a new page waits for fresh answers before it gets what we have */
const PATIENCE = 1500;

/** collects live data and sends it to open pages. there is only one, named
 * "main", so the services see the same traffic however many people visit */
export class LiveHub extends DurableObject<Env> {
  readonly #music = new MusicSource(this.ctx.storage, this.env);
  readonly #games = new GamesSource(this.ctx.storage, this.env);
  readonly #coding = new CodingSource(this.ctx.storage, this.env);
  readonly #focus = new Focus(this.ctx.storage);
  readonly #sources = [this.#music, this.#games, this.#coding];

  /** opens a connection to a page. the hub can sleep while it stays open */
  override fetch() {
    const { 0: page, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    this.ctx.waitUntil(this.#welcome(ours));
    return new Response(null, { status: 101, webSocket: page });
  }

  async getState(): Promise<LiveState> {
    await this.#check();
    return this.#current();
  }

  /** runs when the next check is due */
  override async alarm() {
    // nobody's looking, so there's no reason to check. the next visit starts it
    if (this.ctx.getWebSockets().length === 0) return;
    await this.#update();
  }

  /** my phone just told us */
  async setFocus(status: FocusStatus) {
    await this.#focus.save(status);
    await this.#sendToAll();
  }

  startSpotifyLogin(redirect: string) {
    return this.#music.startLogin(redirect);
  }

  async finishSpotifyLogin(state: string, code: string) {
    const worked = await this.#music.finishLogin(state, code);
    if (worked) await this.#update();
    return worked;
  }

  spotifyStatus() {
    return this.#music.loginStatus();
  }

  async #welcome(page: WebSocket) {
    const checks = this.#check();
    let isLate = false;
    await Promise.race([
      checks,
      new Promise<void>((done) => {
        setTimeout(() => {
          isLate = true;
          done();
        }, PATIENCE);
      }),
    ]);
    // one slow service shouldn't hold up the others
    send(page, await this.#current());
    await checks;
    if (isLate) send(page, await this.#current());
    await this.#planNextCheck();
  }

  async #update() {
    await this.#check();
    await this.#sendToAll();
  }

  async #sendToAll() {
    const state = await this.#current();
    for (const page of this.ctx.getWebSockets()) send(page, state);
    await this.#planNextCheck();
  }

  async #check() {
    await Promise.all(this.#sources.map((source) => source.checkIfDue()));
  }

  async #current(): Promise<LiveState> {
    return {
      now: Date.now(),
      music: await this.#music.current(),
      games: await this.#games.current(),
      coding: await this.#coding.current(),
      focus: await this.#focus.current(),
    };
  }

  async #planNextCheck() {
    const times = await Promise.all([
      ...this.#sources.map((source) => source.nextCheck()),
      this.#focus.endsAt(),
    ]);
    const known = times.filter((time) => time !== null);
    if (known.length > 0) await this.ctx.storage.setAlarm(Math.min(...known));
  }
}

function send(page: WebSocket, state: LiveState) {
  try {
    page.send(JSON.stringify(state));
  } catch {
    // they left while we were checking
  }
}
