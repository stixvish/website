import { exports } from "cloudflare:workers";
import { Hono } from "hono";
import { photoTest } from "./photo-test";

export const api = new Hono<{ Bindings: Env }>().basePath("/api");

api.get("/health", (c) => c.json({ ok: true }));

api.get("/live", async (c) => {
  const hub = exports.LiveHub.getByName("main");
  return c.json(await hub.getState());
});

api.route("/photo-test", photoTest);
