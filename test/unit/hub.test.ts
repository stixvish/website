import { runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { expect, it } from "vitest";

it("returns the time it was last updated", async () => {
  const hub = exports.LiveHub.getByName("main");
  await runInDurableObject(hub, (_instance, state) =>
    state.storage.put("updatedAt", 1234),
  );
  expect(await hub.getState()).toEqual({ updatedAt: 1234 });
});
