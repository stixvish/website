import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

// these IDs aren't secret. they only work with access to the account
const databases = {
  production: "7212f308-1a37-4f57-bda7-e7451eef37d4",
  preview: "63d22883-d008-4521-92c0-2722bfc190ef",
};

export default defineConfig(({ isPreview }) => ({
  worker: {
    name: "website",
    compatibilityDate: "2026-12-17",
    entrypoint,
    env: {
      DB: bindings.d1({
        id: isPreview ? databases.preview : databases.production,
      }),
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
      // keeps errors and anything we log ourselves, but not the record of each
      // visit, which holds the visitor's IP address and location
      logs: { enabled: true, invocationLogs: false },
      redactQueryString: true,
      issues: { enabled: false },
      traces: { enabled: false },
    },
  },
}));
