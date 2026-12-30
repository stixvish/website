import type { Coding } from "../../shared/live";
import { Source, type Checked } from "./source";
import { readLastActive, readWeek } from "./wakatime";

const MINUTE = 60 * 1000;
/** reading and thinking count too, so a short pause doesn't end it */
const ACTIVE_FOR = 10 * MINUTE;
/** the weekly numbers barely move, so there's no need to ask often */
const WEEK_EVERY = 15 * MINUTE;

interface Saved extends Checked {
  lastActive: number;
  week: Coding["week"];
  weekAt: number;
}

/** keeps track of when and what i code. never which project */
export class CodingSource extends Source<Saved> {
  protected readonly service = "wakatime";
  protected readonly savedAs = "coding-1";
  protected readonly every = 2 * MINUTE;
  protected readonly nothing: Saved = {
    lastActive: 0,
    week: null,
    weekAt: 0,
    checkedAt: 0,
    nextCheck: 0,
    failures: 0,
  };

  protected canCheck() {
    return Boolean(this.env.WAKATIME_TOKEN);
  }

  /** what a page is allowed to know */
  async current(): Promise<Coding> {
    const { lastActive, week, failures } = await this.saved();
    if (failures > 1) return { status: "down", week };
    const isActive = Date.now() < lastActive + ACTIVE_FOR;
    return { status: isActive ? "coding" : "recent", week };
  }

  protected async look(before: Saved): Promise<Saved> {
    const token = this.env.WAKATIME_TOKEN ?? "";
    const now = Date.now();
    const weekIsOld = now >= before.weekAt + WEEK_EVERY;
    const [lastActive, week] = await Promise.all([
      readLastActive(token),
      weekIsOld ? readWeek(token) : before.week,
    ]);
    return {
      lastActive,
      week,
      weekAt: weekIsOld ? now : before.weekAt,
      checkedAt: now,
      nextCheck: now + this.every,
      failures: 0,
    };
  }
}
