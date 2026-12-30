import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

// these IDs aren't secret. they only work with access to the account
const databases = {
  production: "7212f308-1a37-4f57-bda7-e7451eef37d4",
  preview: "63d22883-d008-4521-92c0-2722bfc190ef",
};

// these aren't secret either. they only say which login to trust
const access = {
  team: "stixvish",
  app: "34ab0d1db51b76d6a3f50998f529003a542eb6d9ece666d458d1bf8f185249db",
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
      IMAGES: bindings.images(),
      // the album link gives away where photos were taken, so it's a secret.
      // previews don't get it
      ...(isPreview ? {} : { ALBUM_LINK: bindings.secret() }),
      // what i'm listening to, playing and coding. previews don't get this either
      ...(isPreview
        ? {}
        : {
            SPOTIFY_ID: bindings.secret(),
            SPOTIFY_SECRET: bindings.secret(),
            XBOX_KEY: bindings.secret(),
            WAKATIME_TOKEN: bindings.secret(),
            // how my phone proves it's mine when it sends my focus
            FOCUS_TOKEN: bindings.secret(),
          }),
      // who can open the admin page. without these, nobody can
      ...(isPreview
        ? {}
        : {
            ACCESS_TEAM: bindings.text(access.team),
            ACCESS_APP: bindings.text(access.app),
          }),
    },
    exports: {
      LiveHub: exports.durableObject({ storage: "sqlite" }),
      PhotoSync: exports.durableObject({ storage: "sqlite" }),
    },
    // previews can't run on a schedule
    ...(isPreview
      ? {}
      : { triggers: [triggers.scheduled({ schedule: "*/10 * * * *" })] }),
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
