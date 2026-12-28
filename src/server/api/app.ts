import { Hono } from "hono";

export const api = new Hono<{ Bindings: Env }>().basePath("/api");

api.get("/health", (c) => c.json({ ok: true }));
