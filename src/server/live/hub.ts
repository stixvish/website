import { DurableObject } from "cloudflare:workers";
import type { LiveState } from "../../shared/live";
import { MusicSource } from "./music";

/** collects live data and sends it to open pages. there is only one, named
 * "main", so the services see the same traffic however many people visit */
export class LiveHub extends DurableObject<Env> {
  readonly #music = new MusicSource(this.ctx.storage, this.env);

  /** opens a connection to a page. the hub can sleep while it stays open */
  override fetch() {
    const { 0: page, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    this.ctx.waitUntil(this.#welcome(ours));
    return new Response(null, { status: 101, webSocket: page });
  }

  async getState(): Promise<LiveState> {
    await this.#music.checkIfDue();
    return { now: Date.now(), music: await this.#music.current() };
  }

  /** runs when the next check is due */
  override async alarm() {
    // nobody's looking, so there's no reason to check. the next visit starts it
    if (this.ctx.getWebSockets().length === 0) return;
    await this.#update();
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
    send(page, await this.getState());
    await this.#planNextCheck();
  }

  async #update() {
    const state = await this.getState();
    for (const page of this.ctx.getWebSockets()) send(page, state);
    await this.#planNextCheck();
  }

  async #planNextCheck() {
    const next = await this.#music.nextCheck();
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }
}

function send(page: WebSocket, state: LiveState) {
  try {
    page.send(JSON.stringify(state));
  } catch {
    // they left while we were checking
  }
}
