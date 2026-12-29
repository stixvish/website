import { exports } from "cloudflare:workers";
import { Hono } from "hono";
import * as z from "zod";
import { isAdmin } from "../admin/login";
import { readForAdmin } from "../photos/files";
import { listForAdmin, saveDetails } from "../photos/store";

const percent = z.number().min(0).max(100);
const details = z.strictObject({
  // blank means "not written yet", which keeps the photo hidden
  altText: z
    .string()
    .trim()
    .max(1000)
    .transform((text) => text || null),
  focalX: percent,
  focalY: percent,
});
const visibility = z.strictObject({ hidden: z.boolean() });

const photoSync = () => exports.PhotoSync.getByName("main");
const liveHub = () => exports.LiveHub.getByName("main");

export const admin = new Hono<{ Bindings: Env }>();

admin.use(async (c, next) => {
  if (!(await isAdmin(c.req.raw, c.env))) {
    return c.json({ error: "you need to log in" }, 403);
  }
  // another site could make my browser send a request, with my login attached
  const isChange = c.req.method !== "GET";
  if (isChange && c.req.header("origin") !== new URL(c.req.url).origin) {
    return c.json({ error: "changes have to come from this site" }, 403);
  }
  await next();
  if (!c.res.headers.has("cache-control")) {
    c.header("cache-control", "private, no-store");
  }
});

admin.get("/photos", async (c) => c.json(await listForAdmin(c.env.DB)));

admin.get("/images/:fingerprint", async (c) => {
  const image = await readForAdmin(c.env, c.req.param("fingerprint"));
  if (!image) return c.notFound();
  return c.body(image.body, 200, {
    "content-type": image.httpMetadata?.contentType ?? "image/jpeg",
    // a photo's fingerprint changes when the photo does, so my browser can keep it
    "cache-control": "private, max-age=86400",
  });
});

admin.put("/photos/:id/details", async (c) => {
  const body = details.safeParse(await c.req.json().catch(() => null));
  if (!body.success)
    return c.json({ error: "those details aren't valid" }, 400);
  const found = await saveDetails(c.env.DB, c.req.param("id"), body.data);
  return found ? c.json({ ok: true }) : c.notFound();
});

admin.put("/photos/:id/visibility", async (c) => {
  const body = visibility.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "say if it's hidden or not" }, 400);
  const found = await photoSync().setHidden(
    c.req.param("id"),
    body.data.hidden,
  );
  return found ? c.json({ ok: true }) : c.notFound();
});

// answers with null if a sync is already running, or if it failed
admin.post("/sync", async (c) => c.json(await photoSync().sync()));

admin.get("/spotify", async (c) => c.json(await liveHub().spotifyStatus()));

admin.get("/spotify/login", async (c) => {
  const redirect = new URL("/api/admin/spotify/callback", c.req.url);
  // Spotify doesn't allow "localhost"
  if (redirect.hostname === "localhost") redirect.hostname = "127.0.0.1";
  const page = await liveHub().startSpotifyLogin(redirect.href);
  return page ? c.redirect(page) : c.notFound();
});

// where Spotify sends me back to
admin.get("/spotify/callback", async (c) => {
  const { state = "", code } = c.req.query();
  const worked = code && (await liveHub().finishSpotifyLogin(state, code));
  return c.redirect(worked ? "/admin" : "/admin?spotify=failed");
});
