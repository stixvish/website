import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./worker.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "website-test",
    compatibilityDate: "2026-12-17",
    entrypoint,
    env: {
      DB: bindings.d1({ id: "test" }),
      PHOTOS: bindings.r2({ name: "test-photos" }),
      ORIGINALS: bindings.r2({ name: "test-originals" }),
      IMAGES: bindings.images(),
    },
    exports: {
      LiveHub: exports.durableObject({ storage: "sqlite" }),
      PhotoSync: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
