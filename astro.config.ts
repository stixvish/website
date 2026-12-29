import cloudflare from "@astrojs/cloudflare";
import svelte from "@astrojs/svelte";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://vishgupta.com",
  adapter: cloudflare(),
  integrations: [svelte()],
  session: false,
  server: { host: "127.0.0.1" },
});
