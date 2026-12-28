import { handle } from "@astrojs/cloudflare/handler";

export { LiveHub } from "./server/live/hub";
export { PhotoLab } from "./server/photo-lab";

export default {
  fetch: handle,
} satisfies ExportedHandler<Env>;
