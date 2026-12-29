import { env, exports } from "cloudflare:workers";
import {
  afterEach,
  beforeEach,
  expect,
  test,
  vi,
  type MockInstance,
} from "vitest";
import { workStart } from "../../src/server/live/work-hours";
import { CLASSIC, FakeXbox, HOME, MOVIES, PUZZLE, RACING } from "../fakes/xbox";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// chicago is 6 hours behind in winter
const SATURDAY_NOON = Date.parse("2027-01-09T12:00:00-06:00");
const MONDAY = Date.parse("2027-01-11T00:00:00-06:00");

let xbox: FakeXbox;
let errors: MockInstance<typeof console.error>;
let hub: ReturnType<typeof exports.LiveHub.getByName>;

const later = (time: number) => vi.setSystemTime(Date.now() + time);
const games = async () => (await hub.getState()).games;
const card = async () => {
  const { status, game } = await games();
  return `${status}: ${game?.title ?? "nothing"}`;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: SATURDAY_NOON });
  errors = vi.spyOn(console, "error").mockReturnValue();
  env.XBOX_KEY = "made-up-key";
  xbox = new FakeXbox();
  hub = exports.LiveHub.getByName(crypto.randomUUID());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("asks nothing without a key, like in a preview", async () => {
  env.XBOX_KEY = undefined;
  expect(await games()).toEqual({ status: "recent", game: null });
  expect(xbox.requests).toEqual([]);
});

test("shows the game that's on, and only what a card needs", async () => {
  xbox.screen = RACING;
  expect(await games()).toEqual({
    status: "playing",
    game: {
      title: "Made Up Racing",
      art: "https://images.example/100?w=300",
      url: "https://www.xbox.com/en-US/games/store/game/PRODUCT100",
      platform: "xbox",
    },
  });
  // Xbox refuses questions that don't name a language
  expect([...xbox.languages]).toEqual(["en-US"]);
});

test.each([
  ["an app", MOVIES],
  ["the home screen", HOME],
])("doesn't call %s a game", async (_, screen) => {
  xbox.history = [{ id: PUZZLE, playedAt: SATURDAY_NOON - DAY }];
  xbox.screen = screen;
  expect(await card()).toBe("recent: Made Up Puzzles");
});

test("keeps showing the last game after it closes", async () => {
  xbox.screen = RACING;
  await games();
  xbox.screen = MOVIES;
  later(MINUTE);
  expect(await card()).toBe("recent: Made Up Racing");
});

test("ignores old answers that say i'm offline", async () => {
  xbox.screen = RACING;
  await games();
  for (let minute = 0; minute < 4; minute++) {
    xbox.oldAnswers = 1;
    later(MINUTE);
    expect(await card()).toBe("playing: Made Up Racing");
  }
});

test("asks twice at first, in case the first answer is old", async () => {
  xbox.oldAnswers = 1;
  xbox.screen = RACING;
  expect(await card()).toBe("playing: Made Up Racing");
});

test("ends the game right away when the console turns off", async () => {
  xbox.screen = RACING;
  await games();
  xbox.screen = null;
  xbox.confirmed = Date.now();
  later(MINUTE);
  expect(await card()).toBe("recent: Made Up Racing");
});

test("ends the game when nothing has confirmed it in a while", async () => {
  xbox.screen = RACING;
  await games();
  xbox.oldAnswers = 100;
  for (let minute = 0; minute < 6; minute++) {
    later(MINUTE);
    await games();
  }
  expect(await card()).toBe("recent: Made Up Racing");
});

test("doesn't trust a game that xbox stopped confirming", async () => {
  xbox.screen = RACING;
  xbox.confirmed = Date.now() - 10 * MINUTE;
  expect((await games()).status).toBe("recent");
});

test("finds the last game from my history", async () => {
  xbox.history = [
    { id: PUZZLE, playedAt: SATURDAY_NOON - 3 * DAY },
    { id: RACING, playedAt: SATURDAY_NOON - DAY },
  ];
  expect(await card()).toBe("recent: Made Up Racing");
});

test.each([
  ["an app", { type: "Application" }],
  ["hidden on my profile", { visible: false }],
  ["from another store on a PC", { devices: ["Win32"] }],
])("skips anything in my history that's %s", async (_, changes) => {
  xbox.history = [
    { id: RACING, playedAt: SATURDAY_NOON - HOUR, ...changes },
    { id: PUZZLE, playedAt: SATURDAY_NOON - DAY },
  ];
  expect(await card()).toBe("recent: Made Up Puzzles");
});

test("shows a game the store doesn't have", async () => {
  xbox.history = [{ id: CLASSIC, playedAt: SATURDAY_NOON - DAY }];
  xbox.screen = CLASSIC;
  expect(await games()).toEqual({
    status: "playing",
    game: {
      title: "Made Up Classic",
      art: "https://store-images.s-microsoft.com/image/400",
      url: null,
      platform: "xbox",
    },
  });
});

test("still says what i'm playing when the history is broken", async () => {
  xbox.errors = { "/v2/titles": 400 };
  xbox.screen = RACING;
  expect(await card()).toBe("playing: Made Up Racing");
  xbox.screen = MOVIES;
  later(MINUTE);
  expect(await card()).toBe("recent: Made Up Racing");
});

test("two failures in a row say xbox is down", async () => {
  xbox.screen = RACING;
  await games();
  // it still says "200 OK" on the outside
  xbox.errors = { "/v2/presence": 500 };
  later(MINUTE);
  expect(await card()).toBe("playing: Made Up Racing");
  later(MINUTE);
  expect(await card()).toBe("down: Made Up Racing");
  xbox.errors = {};
  later(2 * MINUTE);
  expect(await card()).toBe("playing: Made Up Racing");
});

test("stays well under 150 requests an hour", async () => {
  xbox.history = [{ id: PUZZLE, playedAt: SATURDAY_NOON - DAY }];
  for (let minute = 0; minute < 60; minute++) {
    await games();
    later(MINUTE);
  }
  const asked = xbox.requests.filter((path) => path.startsWith("/v2/"));
  expect(asked.length).toBeLessThan(75);
});

test("never logs or sends the key, my ID or when i played", async () => {
  xbox.screen = RACING;
  const sent = JSON.stringify(await games());
  xbox.errors = { "/v2/presence": 400 };
  later(MINUTE);
  await games();
  const logged = JSON.stringify(errors.mock.calls);
  expect(logged).toContain("xbox answered 400");
  expect(sent + logged).not.toMatch(/made-up-key|25332|playedAt|seenAt|2027/);
});

// the rule that matters most: nothing i play at work ever shows up

test("at work, never asks what's on", async () => {
  vi.setSystemTime(MONDAY + 10 * HOUR);
  xbox.screen = RACING;
  xbox.history = [
    { id: RACING, playedAt: MONDAY + 9.5 * HOUR },
    { id: PUZZLE, playedAt: MONDAY - DAY },
  ];
  expect(await card()).toBe("recent: Made Up Puzzles");
  expect(xbox.requests).not.toContain("/v2/presence");
});

test("freezes the card at 9:00 and starts again at 5:00", async () => {
  vi.setSystemTime(MONDAY + 9 * HOUR - 1000);
  xbox.screen = RACING;
  expect(await card()).toBe("playing: Made Up Racing");
  later(1000);
  expect(await card()).toBe("recent: Made Up Racing");
  xbox.screen = PUZZLE;
  xbox.history = [{ id: PUZZLE, playedAt: MONDAY + 12 * HOUR }];
  vi.setSystemTime(MONDAY + 17 * HOUR - 1000);
  expect(await card()).toBe("recent: Made Up Racing");
  later(MINUTE);
  expect(await card()).toBe("playing: Made Up Puzzles");
});

test("looks up last night's game when nobody visits until i'm at work", async () => {
  xbox.screen = PUZZLE;
  await games();
  xbox.history = [
    { id: PUZZLE, playedAt: SATURDAY_NOON },
    { id: RACING, playedAt: MONDAY - 2 * HOUR },
  ];
  vi.setSystemTime(MONDAY + 11 * HOUR);
  expect(await card()).toBe("recent: Made Up Racing");
});

test.each([
  ["a monday morning", "2027-01-11T08:59:59-06:00", null],
  [
    "9:00 on a monday",
    "2027-01-11T09:00:00-06:00",
    "2027-01-11T09:00:00-06:00",
  ],
  [
    "4:59 on a friday",
    "2027-01-15T16:59:59-06:00",
    "2027-01-15T09:00:00-06:00",
  ],
  ["5:00 on a friday", "2027-01-15T17:00:00-06:00", null],
  ["a saturday", "2027-01-16T12:00:00-06:00", null],
  ["a sunday", "2027-01-17T12:00:00-06:00", null],
  // the clocks change on march 14, so 9:00 is an hour earlier everywhere else
  ["8:59 in summer", "2027-03-15T08:59:59-05:00", null],
  ["9:30 in summer", "2027-03-15T09:30:00-05:00", "2027-03-15T09:00:00-05:00"],
])("work hours: %s", (_, now, start) => {
  expect(workStart(Date.parse(now))).toBe(start && Date.parse(start));
});
