import type { FocusStatus } from "../../shared/live";

/** my phone sends this at least every 3 hours, so 7 means it missed two */
const LASTS = 7 * 60 * 60 * 1000;

interface Saved {
  status: FocusStatus;
  sentAt: number;
}

/** remembers what my phone last said. nothing here ever asks the phone */
export class Focus {
  constructor(private readonly storage: DurableObjectStorage) {}

  save(status: FocusStatus) {
    const saved: Saved = { status, sentAt: Date.now() };
    return this.storage.put("focus", saved);
  }

  /** null when the phone has been quiet for so long that it's just a guess */
  async current(): Promise<FocusStatus | null> {
    const saved = await this.#fresh();
    return saved?.status ?? null;
  }

  /** when the page has to stop showing it, or null if it isn't showing */
  async endsAt() {
    const saved = await this.#fresh();
    return saved ? saved.sentAt + LASTS : null;
  }

  async #fresh() {
    const saved = await this.storage.get<Saved>("focus");
    return saved && Date.now() < saved.sentAt + LASTS ? saved : null;
  }
}
