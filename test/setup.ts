import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, inject } from "vitest";

beforeEach(async () => {
  await applyD1Migrations(env.DB, inject("migrations"));
});
