import { timingSafeEqual } from "node:crypto";
import { exports } from "cloudflare:workers";
import { Hono } from "hono";
import * as z from "zod";
import { focusStatuses } from "../../shared/live";

/** my phone can't log in like I do, so it proves who it is with a token */
export const focus = new Hono<{ Bindings: Env }>();

const message = z.object({ status: z.enum(focusStatuses) });

focus.post("/", async (c) => {
  const sent = c.req.header("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!(await isMyPhone(sent, c.env.FOCUS_TOKEN))) {
    return c.json({ error: "wrong or missing token" }, 401);
  }
  const body = message.safeParse(await c.req.json().catch(() => null));
  if (!body.success) {
    const allowed = focusStatuses.join(", ");
    return c.json({ error: `status has to be one of: ${allowed}` }, 400);
  }
  await exports.LiveHub.getByName("main").setFocus(body.data.status);
  return c.json({ ok: true });
});

async function isMyPhone(sent: string, token: string | undefined) {
  // without a token, like in a preview, nobody gets in
  if (!token) return false;
  // hashing makes them the same length, and comparing them this way always takes
  // as long, so the time it takes says nothing about how close a guess was
  const [a, b] = await Promise.all([hash(sent), hash(token)]);
  return timingSafeEqual(new Uint8Array(a), new Uint8Array(b));
}

function hash(text: string) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}
