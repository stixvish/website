import { exports } from "cloudflare:workers";
import { Hono } from "hono";
import { admin } from "./admin";
import { listPhotos } from "../photos/store";

export const api = new Hono<{ Bindings: Env }>().basePath("/api");

api.get("/health", (c) => c.json({ ok: true }));

api.get("/live", async (c) => {
  const hub = exports.LiveHub.getByName("main");
  return c.json(await hub.getState());
});

api.get("/photos", async (c) => c.json(await listPhotos(c.env.DB)));

api.route("/admin", admin);
