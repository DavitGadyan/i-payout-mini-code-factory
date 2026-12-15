// Browser sign-in to Azure DevOps (Microsoft Entra, OAuth 2.0 authorization code + PKCE, loopback redirect).
// Same public client and scope as Microsoft's Azure DevOps MCP server, so one Microsoft session covers both;
// the second sign-in is normally instant. Tokens live in memory only (nothing written to disk).
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

const CLIENT_ID = "0d50963b-7bb9-4fe7-94c7-a99af00b5136"; // Azure DevOps MCP public client
const SCOPE = "499b84ac-1321-427f-aa17-267ca6975798/.default offline_access openid profile";
const ZERO = "00000000-0000-0000-0000-000000000000";
const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

let cache = null; // { access, refresh, expires, tenant }

export async function orgTenant(org) {
  const res = await fetch(`https://vssps.dev.azure.com/${encodeURIComponent(org)}`, { method: "HEAD" });
  const t = res.headers.get("x-vss-resourcetenant");
  return t && t !== ZERO ? t : "organizations";
}

function openBrowser(url) {
  const cmd = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }).unref();
}

async function tokenRequest(tenant, form) {
  const res = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, scope: SCOPE, ...form }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`sign-in failed: ${body.error_description?.split("\r\n")[0] || body.error || res.status}`);
  return body;
}

function remember(tenant, t) {
  cache = { tenant, access: t.access_token, refresh: t.refresh_token || cache?.refresh, expires: Date.now() + (t.expires_in - 120) * 1000 };
  return cache.access;
}

async function interactive({ tenant, loginHint, timeoutMs }) {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(16));
  return await new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      const u = new URL(req.url, "http://localhost");
      if (u.pathname !== "/") { res.writeHead(404).end(); return; }
      const done = (ok, msg) => {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<html><body style="font-family:sans-serif;padding:3em"><h2>${ok ? "✅ Signed in to Azure DevOps" : "❌ Sign-in failed"}</h2><p>${msg}</p><p>You can close this tab and return to Claude.</p></body></html>`);
        server.close();
      };
      if (u.searchParams.get("state") !== state) { done(false, "state mismatch"); return reject(new Error("sign-in state mismatch")); }
      const err = u.searchParams.get("error_description") || u.searchParams.get("error");
      if (err) { done(false, err); return reject(new Error(`sign-in failed: ${err}`)); }
      try {
        const t = await tokenRequest(tenant, { grant_type: "authorization_code", code: u.searchParams.get("code"), redirect_uri: redirect, code_verifier: verifier });
        done(true, "Claude can now read your board and push your approved branches.");
        resolve(remember(tenant, t));
      } catch (e) { done(false, e.message); reject(e); }
    });
    let redirect;
    server.listen(0, "127.0.0.1", () => {
      redirect = `http://localhost:${server.address().port}`;
      const q = new URLSearchParams({
        client_id: CLIENT_ID, response_type: "code", redirect_uri: redirect, scope: SCOPE, state,
        code_challenge: challenge, code_challenge_method: "S256", ...(loginHint ? { login_hint: loginHint } : {}),
      });
      const url = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize?${q}`;
      process.stderr.write(`ipayout: sign in to Azure DevOps in your browser. If no tab opened, open:\n${url}\n`);
      openBrowser(url);
    });
    setTimeout(() => { server.close(); reject(new Error("sign-in timed out — the browser window was not completed")); }, timeoutMs).unref();
  });
}

/** Access token for Azure DevOps: cached → refreshed → browser sign-in. */
export async function getToken(settings, { timeoutMs = 180_000 } = {}) {
  if (cache && Date.now() < cache.expires) return cache.access;
  const tenant = cache?.tenant || (await orgTenant(settings.org));
  if (cache?.refresh) {
    try { return remember(tenant, await tokenRequest(tenant, { grant_type: "refresh_token", refresh_token: cache.refresh })); } catch { /* fall through */ }
  }
  return await interactive({ tenant, loginHint: settings.email, timeoutMs });
}

export function signedIn() {
  return !!cache && Date.now() < cache.expires;
}
