import { exports } from "cloudflare:workers";
import { Hono } from "hono";
import { admin } from "./admin";
import { focus } from "./focus";
import { listPhotos } from "../photos/store";

export const api = new Hono<{ Bindings: Env }>().basePath("/api");

api.get("/health", (c) => c.json({ ok: true }));

api.get("/live", async (c) => {
  const hub = exports.LiveHub.getByName("main");
  return c.json(await hub.getState());
});

// stays open, so changes reach the page as they happen
api.get("/live/socket", (c) => {
  if (c.req.header("upgrade") !== "websocket") {
    return c.json({ error: "this address is only for websockets" }, 426);
  }
  return exports.LiveHub.getByName("main").fetch(c.req.raw);
});

api.get("/photos", async (c) => c.json(await listPhotos(c.env.DB)));

api.route("/focus", focus);

api.route("/admin", admin);
