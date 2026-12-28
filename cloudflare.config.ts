import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

export default defineConfig(({ isPreview }) => ({
  worker: {
    name: "website",
    compatibilityDate: "2026-12-17",
    entrypoint,
    env: {
      PHOTOS: bindings.r2({
        name: isPreview ? "website-photos-preview" : "website-photos",
      }),
      // full-size copies. this bucket must never be public
      ORIGINALS: bindings.r2({
        name: isPreview ? "website-originals-preview" : "website-originals",
      }),
    },
    exports: {
      LiveHub: exports.durableObject({ storage: "sqlite" }),
    },
    domains: ["vishgupta.com"],
    workersDev: false,
    previewUrls: true,
    observability: {
      logs: { enabled: true, invocationLogs: false },
      redactQueryString: true,
      issues: { enabled: false },
      traces: { enabled: false },
    },
  },
}));
