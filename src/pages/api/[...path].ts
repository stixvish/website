import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { api } from "../../server/api/app";

// runs on every request instead of being built ahead of time
export const prerender = false;

export const ALL: APIRoute = ({ request, locals }) =>
  api.fetch(request, env, locals.cfContext);
