import { explain, ServiceError } from "./service";

/** what every service has to remember between checks */
export interface Checked {
  checkedAt: number;
  nextCheck: number;
  /** in a row. one can be bad luck, so it takes two to call it down */
  failures: number;
}

/** something the live hub checks on a timer. the hub owns the only one */
export abstract class Source<Saved extends Checked> {
  protected abstract readonly service: string;
  /** change this when `Saved` changes, so old data isn't read as the new kind */
  protected abstract readonly savedAs: string;
  protected abstract readonly nothing: Saved;
  /** how often to check while someone is on the site */
  protected abstract readonly every: number;
  #checking: Promise<void> | null = null;

  constructor(
    protected readonly storage: DurableObjectStorage,
    protected readonly env: Env,
  ) {}

  /** whether we have what we need to ask */
  protected abstract canCheck(): boolean | Promise<boolean>;
  /** asks the service, and returns what to remember */
  protected abstract look(before: Saved): Promise<Saved>;

  /** when to check next, or null if we can't */
  async nextCheck() {
    if (!(await this.canCheck())) return null;
    return (await this.saved()).nextCheck;
  }

  /** asks the service, unless we asked a moment ago */
  async checkIfDue() {
    const next = await this.nextCheck();
    if (next === null || Date.now() < next) return;
    // everyone who arrives during a check waits for the same one
    this.#checking ??= this.#check().finally(() => {
      this.#checking = null;
    });
    await this.#checking;
  }

  async #check() {
    const saved = await this.saved();
    try {
      await this.save(await this.look(saved));
    } catch (error) {
      console.error(`${this.service} check failed:`, explain(error));
      const failures = saved.failures + 1;
      // waits longer each time, up to 16 times as long
      const backoff = this.every * 2 ** Math.min(failures - 1, 4);
      const wait = error instanceof ServiceError ? error.wait : 0;
      const nextCheck = Date.now() + Math.max(backoff, wait);
      await this.save({ ...saved, failures, nextCheck });
    }
  }

  protected async saved() {
    return (await this.storage.get<Saved>(this.savedAs)) ?? this.nothing;
  }

  protected save(saved: Saved) {
    return this.storage.put(this.savedAs, saved);
  }
}
