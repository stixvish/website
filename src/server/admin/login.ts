import { createRemoteJWKSet, jwtVerify } from "jose";

/** Cloudflare's public keys, which prove that a login really came from Access */
let keys: ReturnType<typeof createRemoteJWKSet> | undefined;

/**
 * checks that Cloudflare Access let this person in. Access guards the address
 * too, but checking here keeps strangers out even if that's set up wrong
 */
export async function isAdmin(request: Request, env: Env) {
  // there's no Access on your own computer. a build never includes this line
  if (import.meta.env.MODE === "development") return true;

  // previews don't have these, so nobody can get in there
  if (!env.ACCESS_TEAM || !env.ACCESS_APP) return false;
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return false;

  const team = `https://${env.ACCESS_TEAM}.cloudflareaccess.com`;
  keys ??= createRemoteJWKSet(new URL(`${team}/cdn-cgi/access/certs`));
  try {
    await jwtVerify(token, keys, {
      issuer: team,
      audience: env.ACCESS_APP,
      algorithms: ["RS256"],
    });
    return true;
  } catch {
    return false;
  }
}
