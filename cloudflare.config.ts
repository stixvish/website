import { defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "website",
    compatibilityDate: "2026-12-17",
    entrypoint,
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
});
