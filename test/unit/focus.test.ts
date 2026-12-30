import {
  reset,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../../src/server/api/app";
import type { LiveState } from "../../src/shared/live";

const HOUR = 60 * 60 * 1000;

const later = (time: number) => vi.setSystemTime(Date.now() + time);
const hub = () => exports.LiveHub.getByName("main");
const focus = async () => (await hub().getState()).focus;

function send(body: unknown, token = "made-up-token") {
  return api.request(
    "/api/focus",
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
    env,
  );
}

/** opens a page and collects what it's told about my focus */
async function openPage() {
  const response = await hub().fetch("https://example.com/", {
    headers: { upgrade: "websocket" },
  });
  const socket = response.webSocket;
  if (!socket) throw new Error("the hub didn't open a connection");
  const received: LiveState["focus"][] = [];
  socket.addEventListener("message", ({ data }) => {
    const state: LiveState = JSON.parse(String(data));
    received.push(state.focus);
  });
  socket.accept();
  await vi.waitFor(() => expect(received).toHaveLength(1));
  return received;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
  env.FOCUS_TOKEN = "made-up-token";
});

afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

test.each(["free", "working", "busy"])("shows %s", async (status) => {
  expect((await send({ status })).status).toBe(200);
  expect(await focus()).toBe(status);
});

test.each(["guess", "", "made-up-token-and-more", "made-up-toke"])(
  "refuses the token '%s'",
  async (token) => {
    expect((await send({ status: "free" }, token)).status).toBe(401);
    expect(await focus()).toBeNull();
  },
);

test("refuses everyone when there's no token, like in a preview", async () => {
  env.FOCUS_TOKEN = undefined;
  for (const token of ["", "undefined", "made-up-token"]) {
    expect((await send({ status: "free" }, token)).status).toBe(401);
  }
});

test.each([{ status: "Therapy" }, { status: "" }, {}, [], "not json", ""])(
  "refuses %j, and never repeats it",
  async (body) => {
    const response = await send(body);
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("Therapy");
    expect(await focus()).toBeNull();
  },
);

test("disappears after 7 quiet hours", async () => {
  await send({ status: "free" });
  later(7 * HOUR - 1);
  expect(await focus()).toBe("free");
  later(1);
  expect(await focus()).toBeNull();
});

test("saying the same thing again keeps it going", async () => {
  await send({ status: "busy" });
  later(6 * HOUR);
  await send({ status: "busy" });
  later(6 * HOUR);
  expect(await focus()).toBe("busy");
});

test("open pages hear about it right away, and when it runs out", async () => {
  const received = await openPage();
  await send({ status: "working" });
  await vi.waitFor(() => expect(received).toEqual([null, "working"]));
  const next = await runInDurableObject(hub(), (_, ctx) =>
    ctx.storage.getAlarm(),
  );
  expect(next).toBeGreaterThan(Date.now() + 6.9 * HOUR);
  later(7 * HOUR);
  await runDurableObjectAlarm(hub());
  await vi.waitFor(() => expect(received).toEqual([null, "working", null]));
});
