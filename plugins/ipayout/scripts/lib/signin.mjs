// One Azure DevOps sign-in for everything (Microsoft Entra device code flow — no localhost, no browser tabs
// per process). The refresh token is kept in the OS credential store, so the user signs in once per machine;
// access tokens live in memory and are refreshed silently.
import { spawn } from "node:child_process";
import { deleteSecret, getSecret, keystoreName, setSecret } from "./keystore.mjs";

// Microsoft first-party public client (Azure CLI): device code allowed, pre-authorized for Azure DevOps.
// (The Azure DevOps MCP client starts device codes but cannot redeem them without a secret — AADSTS7000218.)
export const CLIENT_ID = "04b07795-8ddb-461a-bbee-02f9e1bf7b46";
const SCOPE = "499b84ac-1321-427f-aa17-267ca6975798/.default offline_access openid profile";
const ZERO = "00000000-0000-0000-0000-000000000000";

let cache = null; // { access, expires, tenant }
let pending = null; // { userCode, uri, expiresAt, promise, error }

export class SignInRequired extends Error {
  constructor(info) {
    super(`Sign-in needed: open ${info.uri} and enter the code ${info.userCode} (copied to your clipboard). Then try again.`);
    this.info = info;
  }
}

const login = (tenant) => `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`;
const keyFor = (org) => `refresh:${org.toLowerCase()}`;

export async function orgTenant(org) {
  const res = await fetch(`https://vssps.dev.azure.com/${encodeURIComponent(org)}`, { method: "HEAD" });
  const t = res.headers.get("x-vss-resourcetenant");
  return t && t !== ZERO ? t : "organizations";
}

async function post(url, form) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: CLIENT_ID, ...form }) });
  return { ok: res.ok, body: await res.json() };
}

function remember(org, tenant, t) {
  cache = { tenant, access: t.access_token, expires: Date.now() + (t.expires_in - 120) * 1000 };
  if (t.refresh_token) setSecret(keyFor(org), JSON.stringify({ tenant, refresh: t.refresh_token }));
  return cache.access;
}

function helpUser(code, uri) {
  const copy = process.platform === "darwin" ? ["pbcopy", []] : process.platform === "win32" ? ["clip", []] : ["xclip", ["-selection", "clipboard"]];
  try { const p = spawn(copy[0], copy[1], { stdio: ["pipe", "ignore", "ignore"] }); p.on("error", () => {}); p.stdin.end(code); } catch { /* clipboard optional */ }
  const open = process.platform === "darwin" ? ["open", [uri]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", uri]] : ["xdg-open", [uri]];
  try { const p = spawn(open[0], open[1], { stdio: "ignore", detached: true }); p.on("error", () => {}); p.unref(); } catch { /* browser optional */ }
}

/** Start the device code sign-in (idempotent while one is pending). Returns what the user must do. */
export async function startSignIn(settings) {
  if (pending && !pending.error && Date.now() < pending.expiresAt) return { userCode: pending.userCode, uri: pending.uri, pending: true };
  const tenant = await orgTenant(settings.org);
  const dc = await post(`${login(tenant)}/devicecode`, { scope: SCOPE });
  if (!dc.ok) throw new Error(`sign-in could not start: ${dc.body.error_description?.split("\r\n")[0] || dc.body.error}`);
  const { device_code, user_code, verification_uri, interval = 5, expires_in = 900 } = dc.body;
  pending = { userCode: user_code, uri: verification_uri, expiresAt: Date.now() + expires_in * 1000 };
  pending.promise = (async () => {
    while (Date.now() < pending.expiresAt) {
      await new Promise((r) => setTimeout(r, interval * 1000));
      const t = await post(`${login(tenant)}/token`, { grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code });
      if (t.ok) { const tok = remember(settings.org, tenant, t.body); pending = null; return tok; }
      if (!["authorization_pending", "slow_down"].includes(t.body.error)) {
        const msg = t.body.error_description?.split("\r\n")[0] || t.body.error;
        pending.error = msg;
        throw new Error(`sign-in failed: ${msg}`);
      }
    }
    pending.error = "the code expired";
    throw new Error("sign-in code expired — start again");
  })();
  pending.promise.catch(() => {}); // surfaced via waitForSignIn / getToken
  helpUser(user_code, verification_uri);
  return { userCode: user_code, uri: verification_uri, pending: true };
}

/** Wait up to `ms` for a pending sign-in to finish. */
export async function waitForSignIn(ms = 60_000) {
  if (!pending) return !!cache;
  const timeout = new Promise((r) => setTimeout(() => r(null), ms).unref());
  try { return !!(await Promise.race([pending.promise, timeout])); } catch (e) { throw e; }
}

/** Access token: memory → stored refresh token → pending sign-in → SignInRequired (starts the device code). */
export async function getToken(settings, { waitMs = 20_000 } = {}) {
  if (cache && Date.now() < cache.expires) return cache.access;
  const stored = getSecret(keyFor(settings.org));
  if (stored) {
    const { tenant, refresh } = JSON.parse(stored);
    const t = await post(`${login(tenant)}/token`, { grant_type: "refresh_token", refresh_token: refresh, scope: SCOPE });
    if (t.ok) return remember(settings.org, tenant, t.body);
    deleteSecret(keyFor(settings.org)); // expired or revoked → sign in again
  }
  if (pending && !pending.error) {
    if (await waitForSignIn(waitMs)) return cache.access;
  }
  const info = await startSignIn(settings);
  throw new SignInRequired(info);
}

export function signInStatus(settings) {
  return {
    signedIn: !!(cache && Date.now() < cache.expires) || !!getSecret(keyFor(settings.org)),
    pending: pending && !pending.error ? { userCode: pending.userCode, uri: pending.uri } : null,
    lastError: pending?.error || null,
    storedIn: keystoreName(),
  };
}

export function signOut(settings) {
  cache = null;
  pending = null;
  deleteSecret(keyFor(settings.org));
}
