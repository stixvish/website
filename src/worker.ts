import { handle } from "@astrojs/cloudflare/handler";

export { LiveHub } from "./server/live/hub";

export default {
  fetch: handle,
} satisfies ExportedHandler<Env>;
