import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "website",
    compatibilityDate: "2026-12-17",
    entrypoint,
    env: {
      IMAGES: bindings.images(),
    },
    // records how much processing time each request takes
    observability: { enabled: true },
    exports: {
      LiveHub: exports.durableObject({ storage: "sqlite" }),
      PhotoLab: exports.durableObject({ storage: "sqlite" }),
    },
    domains: ["vishgupta.com"],
    workersDev: false,
    previewUrls: true,
  },
});
