import type { LiveState } from "../../shared/live";

const FIRST_RETRY = 1000;
const LONGEST_RETRY = 60_000;

/** keeps the page connected to the live hub */
export class LiveFeed {
  state = $state.raw<LiveState | null>(null);
  /** how far this device's clock is ahead of the server's */
  clockAhead = 0;

  #socket: WebSocket | null = null;
  #retry: ReturnType<typeof setTimeout> | undefined;
  #wait = FIRST_RETRY;

  /** returns a function that disconnects for good */
  start() {
    const update = () => {
      // a tab nobody can see doesn't need updates
      if (document.hidden) this.#disconnect();
      else this.#connect();
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      this.#disconnect();
    };
  }

  #connect() {
    if (this.#socket) return;
    const socket = new WebSocket("/api/live/socket");
    this.#socket = socket;
    socket.onmessage = ({ data }) => {
      const state: LiveState = JSON.parse(data);
      this.clockAhead = Date.now() - state.now;
      this.state = state;
      this.#wait = FIRST_RETRY;
    };
    socket.onclose = () => {
      if (this.#socket !== socket) return;
      this.#socket = null;
      // waits a random bit longer, so pages don't all come back at once
      this.#retry = setTimeout(
        () => this.#connect(),
        this.#wait * (1 + Math.random()),
      );
      this.#wait = Math.min(this.#wait * 2, LONGEST_RETRY);
    };
  }

  #disconnect() {
    clearTimeout(this.#retry);
    const socket = this.#socket;
    this.#socket = null;
    socket?.close();
  }
}
