// a small Worker for the unit tests, because the real one needs a full Astro build
export { LiveHub } from "../src/server/live/hub";
export { PhotoSync } from "../src/server/photos/sync";

export default {
  fetch: () => new Response(null, { status: 404 }),
} satisfies ExportedHandler<Env>;
