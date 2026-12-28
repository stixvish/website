import cloudflare from "@astrojs/cloudflare";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://vishgupta.com",
  adapter: cloudflare(),
  session: false,
});
