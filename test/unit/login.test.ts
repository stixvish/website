import { env } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { isAdmin } from "../../src/server/admin/login";

const TEAM = "https://made-up.cloudflareaccess.com";
const APP = "made-up-app";
const real = await generateKeyPair("RS256");
const fake = await generateKeyPair("RS256");

interface Login {
  key?: CryptoKey;
  issuer?: string;
  audience?: string;
  expires?: string;
}

function token(login: Login = {}) {
  return new SignJWT({ email: "me@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "made-up-key" })
    .setIssuer(login.issuer ?? TEAM)
    .setAudience(login.audience ?? APP)
    .setIssuedAt()
    .setExpirationTime(login.expires ?? "1h")
    .sign(login.key ?? real.privateKey);
}

function visit(login?: string) {
  return new Request("https://example.com/admin", {
    headers: login ? { "cf-access-jwt-assertion": login } : {},
  });
}

const settings = { ...env, ACCESS_TEAM: "made-up", ACCESS_APP: APP } as Env;

beforeAll(async () => {
  const key = await exportJWK(real.publicKey);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    expect(String(input)).toBe(`${TEAM}/cdn-cgi/access/certs`);
    return Response.json({ keys: [{ ...key, kid: "made-up-key" }] });
  });
});

afterAll(() => {
  vi.restoreAllMocks();
});

test("a login from Access gets in", async () => {
  expect(await isAdmin(visit(await token()), settings)).toBe(true);
});

test.each<[string, Login]>([
  ["signed by someone else", { key: fake.privateKey }],
  ["for another app", { audience: "another-app" }],
  ["from another team", { issuer: "https://other.cloudflareaccess.com" }],
  ["that has expired", { expires: "-1h" }],
])("a login %s doesn't get in", async (_, login) => {
  expect(await isAdmin(visit(await token(login)), settings)).toBe(false);
});

test("nobody gets in without a login", async () => {
  expect(await isAdmin(visit(), settings)).toBe(false);
  expect(await isAdmin(visit("nonsense"), settings)).toBe(false);
});

test("nobody gets in when Access isn't set up", async () => {
  const none = { ...env, ACCESS_TEAM: undefined, ACCESS_APP: undefined } as Env;
  expect(await isAdmin(visit(await token()), none)).toBe(false);
});
