// Device-code sign-in, keychain reuse, REST tools and workspace rule — Azure AD and Azure DevOps mocked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";

process.env.IPAYOUT_KEYSTORE = "memory";
const settings = { org: "contoso", project: "Payments", email: "dev@contoso.com", auth: "browser", config: { allowed_repos: [] } };
const json = (b, status = 200) => ({ ok: status < 400, status, headers: new Map([["content-type", "application/json"]]), json: async () => b, text: async () => JSON.stringify(b) });

test("device code: one sign-in, then silent refresh from the keystore; no localhost", async () => {
  const S = await import("../scripts/lib/signin.mjs");
  const K = await import("../scripts/lib/keystore.mjs");
  let polls = 0;
  const seen = [];
  globalThis.fetch = async (url, opts = {}) => {
    seen.push(String(url));
    if (opts.method === "HEAD") return { ok: true, status: 200, headers: new Map([["x-vss-resourcetenant", "tenant-1"]]) };
    const body = new URLSearchParams(opts.body);
    if (String(url).endsWith("/devicecode")) return json({ device_code: "dc", user_code: "ABCD-1234", verification_uri: "https://login.microsoft.com/device", interval: 0.01, expires_in: 60 });
    if (body.get("grant_type")?.endsWith("device_code")) return ++polls < 2 ? json({ error: "authorization_pending" }, 400) : json({ access_token: "AT1", refresh_token: "RT1", expires_in: 3600 });
    if (body.get("grant_type") === "refresh_token") return body.get("refresh_token") === "RT1" ? json({ access_token: "AT2", refresh_token: "RT2", expires_in: 3600 }) : json({ error: "invalid_grant" }, 400);
    return json({}, 404);
  };
  await assert.rejects(S.getToken(settings, { waitMs: 0 }), (e) => e instanceof S.SignInRequired && e.info.userCode === "ABCD-1234");
  assert.equal(await S.waitForSignIn(5000), true);
  assert.equal(await S.getToken(settings), "AT1");
  assert.ok(!seen.some((u) => u.includes("localhost")), "no localhost redirect");
  assert.match(K.getSecret("refresh:contoso"), /RT1/, "refresh token kept in the keystore");
  // new process: memory cache gone, keystore still has the token → silent refresh, no new code
  S.signOut({ ...settings, org: "other" });
  const fresh = await import("../scripts/lib/signin.mjs?again");
  assert.equal(await fresh.getToken(settings), "AT2");
  assert.match(K.getSecret("refresh:contoso"), /RT2/, "rotated refresh token stored");
  S.signOut(settings);
  assert.equal(K.getSecret("refresh:contoso"), null);
});

test("REST tools: board query, draft PR with reviewers, real mentions", async () => {
  const A = await import("../scripts/lib/ado.mjs");
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    calls.push({ u, method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : null });
    if (u.includes("/wiql")) return json({ workItems: [{ id: 1 }, { id: 2 }] });
    if (u.includes("/workitemsbatch")) return json({ value: [1, 2].map((id) => ({ id, rev: 1, fields: { "System.WorkItemType": "Issue", "System.Title": `t${id}`, "System.State": "To Do", "System.CreatedBy": { displayName: "Ann", uniqueName: "ann@contoso.com" } } })) });
    if (u.includes("/identities")) return json({ value: [{ id: "guid-lead", providerDisplayName: "Lead" }] });
    if (u.includes("/pullrequests") && opts.method === "POST") return json({ pullRequestId: 7, isDraft: true });
    return json({});
  };
  const items = await A.boardQuery(settings, { wiql: "SELECT …" }, { header: "Bearer x" });
  assert.deepEqual(items.map((i) => [i.id, i.title, i.createdBy.email]), [[1, "t1", "ann@contoso.com"], [2, "t2", "ann@contoso.com"]]);
  const lead = await A.identityFind(settings, "lead@contoso.com", { header: "Bearer x" });
  assert.equal(A.mention(lead), "@<guid-lead>");
  const pr = await A.prCreate(settings, "payout-api", { sourceRefName: "refs/heads/ticket/1-x", targetRefName: "refs/heads/main", title: "#1 x", description: "d", workItemId: 1, reviewerIds: [lead.id] }, { header: "Bearer x" });
  const body = calls.find((c) => c.method === "POST" && c.u.includes("/pullrequests")).body;
  assert.equal(body.isDraft, true, "always draft");
  assert.deepEqual(body.workItemRefs, [{ id: "1" }]);
  assert.deepEqual(body.reviewers, [{ id: "guid-lead" }]);
  assert.match(pr.url, /\/_git\/payout-api\/pullrequest\/7$/);
});

test("workspace is never the plugin repository", async () => {
  const { loadSettings } = await import("../scripts/lib/settings.mjs");
  const pluginRepo = mkdtempSync(join(tmpdir(), "plugrepo-"));
  mkdirSync(join(pluginRepo, ".claude-plugin"), { recursive: true });
  (await import("node:fs")).writeFileSync(join(pluginRepo, ".claude-plugin", "marketplace.json"), "{}");
  const s1 = loadSettings({ CLAUDE_PROJECT_DIR: pluginRepo, IPAYOUT_ADO_ORG: "contoso" });
  assert.equal(s1.workspaceRoot, join(homedir(), "ipayout-work", "contoso"));
  const normal = mkdtempSync(join(tmpdir(), "ws-"));
  assert.equal(loadSettings({ CLAUDE_PROJECT_DIR: normal }).workspaceRoot, normal);
});
