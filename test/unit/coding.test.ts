import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import {
  afterEach,
  beforeEach,
  expect,
  test,
  vi,
  type MockInstance,
} from "vitest";
import { duration } from "../../src/components/live/duration";
import { FakeWakaTime } from "../fakes/wakatime";

const MINUTE = 60 * 1000;
const HOUR = 60 * 60;

let wakatime: FakeWakaTime;
let errors: MockInstance<typeof console.error>;
let hub: ReturnType<typeof exports.LiveHub.getByName>;

const later = (time: number) => vi.setSystemTime(Date.now() + time);
const coding = async () => (await hub.getState()).coding;
const status = async () => (await coding()).status;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  errors = vi.spyOn(console, "error").mockReturnValue();
  env.WAKATIME_TOKEN = "made-up-token";
  wakatime = new FakeWakaTime();
  hub = exports.LiveHub.getByName(crypto.randomUUID());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("asks nothing without a token, like in a preview", async () => {
  env.WAKATIME_TOKEN = undefined;
  expect(await coding()).toEqual({ status: "recent", week: null });
  expect(wakatime.requests).toEqual([]);
});

test("adds up the week, and only keeps what a card needs", async () => {
  wakatime.days = [
    { TypeScript: 2 * HOUR, Bash: 600 },
    {},
    { TypeScript: HOUR, Svelte: 2 * HOUR, Other: 500, Markdown: 59 },
  ];
  expect(await coding()).toEqual({
    status: "recent",
    week: {
      seconds: 5 * HOUR + 600 + 500 + 59,
      languages: [
        { name: "TypeScript", seconds: 3 * HOUR },
        { name: "Svelte", seconds: 2 * HOUR },
        { name: "Bash", seconds: 600 },
      ],
    },
  });
});

test("shows the 5 biggest languages", async () => {
  wakatime.days = [{ a: 100, b: 200, c: 300, d: 400, e: 500, f: 600 }];
  const names = (await coding()).week?.languages.map(({ name }) => name);
  expect(names).toEqual(["f", "e", "d", "c", "b"]);
});

test("says i'm coding until i've stopped for 10 minutes", async () => {
  wakatime.lastActive = Date.now() - MINUTE;
  expect(await status()).toBe("coding");
  later(8 * MINUTE);
  expect(await status()).toBe("coding");
  later(2 * MINUTE);
  expect(await status()).toBe("recent");
  wakatime.lastActive = Date.now();
  later(2 * MINUTE);
  expect(await status()).toBe("coding");
});

test("works for someone who has never coded", async () => {
  wakatime.lastActive = null;
  expect(await coding()).toEqual({
    status: "recent",
    week: { seconds: 0, languages: [] },
  });
});

test("asks about the week less often than about right now", async () => {
  for (let minute = 0; minute < 30; minute++) {
    await coding();
    later(MINUTE);
  }
  const count = (name: string) =>
    wakatime.requests.filter((path) => path === name).length;
  expect(count("current")).toBe(15);
  expect(count("summaries")).toBe(2);
});

test.each([
  ["an error", 500],
  ["a redirect, which means slow down", 302],
])("two failures in a row say it's down: %s", async (_, code) => {
  wakatime.days = [{ TypeScript: HOUR }];
  wakatime.lastActive = Date.now();
  await coding();
  wakatime.broken = {
    status: code,
    headers: { location: "https://example.com/" },
  };
  later(2 * MINUTE);
  expect(await status()).toBe("coding");
  later(2 * MINUTE);
  const { status: now, week } = await coding();
  expect(now).toBe("down");
  expect(week?.seconds).toBe(HOUR);
});

test("never sends, saves or logs a project, computer, email or token", async () => {
  wakatime.days = [{ TypeScript: HOUR }];
  wakatime.lastActive = Date.now();
  const sent = JSON.stringify(await hub.getState());
  wakatime.broken = { status: 500 };
  later(2 * MINUTE);
  await coding();
  const logged = JSON.stringify(errors.mock.calls);
  expect(logged).toContain("wakatime answered 500");
  const saved = await runInDurableObject(hub, async (_, ctx) =>
    JSON.stringify([...(await ctx.storage.list())]),
  );
  expect(saved).toContain("TypeScript");
  expect(sent + logged + saved).not.toMatch(/secret|made-up-token/);
});

test.each([
  [0, "0 minutes"],
  [60, "1 minute"],
  [3600, "1 hour"],
  [39_480, "10 hours 58 minutes"],
  // rounds up to the next hour, not to "60 minutes"
  [3599, "1 hour"],
])("%i seconds is written as %s", (seconds, expected) => {
  expect(duration(seconds)).toBe(expected);
});
