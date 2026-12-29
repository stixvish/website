import { handle } from "@astrojs/cloudflare/handler";
import { exports } from "cloudflare:workers";

export { LiveHub } from "./server/live/hub";
export { PhotoSync } from "./server/photos/sync";

export default {
  fetch: handle,
  // only wakes the photo sync, because a scheduled job gets very little
  // processing time and a Durable Object gets plenty
  async scheduled() {
    await exports.PhotoSync.getByName("main").sync();
  },
} satisfies ExportedHandler<Env>;
