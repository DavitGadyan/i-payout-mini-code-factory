// Access verification against a mocked Azure DevOps REST API.
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessCheck, isAzureDevOpsUrl } from "../scripts/lib/ado.mjs";

const settings = { org: "contoso", project: "Payments", email: "dev@contoso.com", auth: "pat", pat: "x", config: { allowed_repos: ["payout-api"] } };

function mockFetch(perms) {
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    const json = (body) => ({ ok: true, status: 200, headers: new Map([["content-type", "application/json"]]), json: async () => body });
    if (u.pathname.endsWith("/connectionData")) return json({ authenticatedUser: { id: "u1", providerDisplayName: "Dev One", properties: { Account: { $value: "dev@contoso.com" } } } });
    if (u.pathname.endsWith("/_apis/projects")) return json({ value: [{ name: "Payments", id: "p1" }, { name: "Other", id: "p2" }] });
    if (u.pathname.includes("/classificationnodes/areas")) return json({ identifier: "area-guid" });
    if (u.pathname.includes("/git/repositories")) return json({ value: [{ name: "payout-api", id: "r1", defaultBranch: "refs/heads/main" }, { name: "ledger", id: "r2" }] });
    if (u.pathname.includes("/_apis/permissions/")) {
      const [, , , , ns, bit] = u.pathname.split("/");
      const tokens = u.searchParams.get("tokens").split(",");
      return json({ value: tokens.map((t) => !!perms[`${ns}:${bit}:${t}`]) });
    }
    return { ok: false, status: 404, headers: new Map(), json: async () => ({}) };
  };
}

test("reports identity, project, work item and per-repo permissions with allowlist", async () => {
  const G = "2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87", W = "83e28ad4-2d72-4ceb-97b0-c7726d5502c3";
  const perms = { [`${W}:16:vstfs:///Classification/Node/area-guid`]: true, [`${W}:32:vstfs:///Classification/Node/area-guid`]: true };
  for (const bit of [2, 4, 16, 16384]) perms[`${G}:${bit}:repoV2/p1/r1`] = true;
  perms[`${G}:2:repoV2/p1/r2`] = true; // read-only on "ledger"
  mockFetch(perms);
  const a = await accessCheck(settings, { header: "Basic eA==" });
  assert.equal(a.identity.account, "dev@contoso.com");
  assert.equal(a.emailMatches, true);
  assert.deepEqual(a.workItems, { read: true, write: true });
  const api = a.repos.find((r) => r.name === "payout-api");
  const led = a.repos.find((r) => r.name === "ledger");
  assert.equal(api.canDeliver, true);
  assert.equal(led.read, true);
  assert.equal(led.contribute, false);
  assert.equal(led.allowedByPolicy, false);
  assert.equal(led.canDeliver, false);
});

test("missing project and no sign-in are reported clearly", async () => {
  mockFetch({});
  const a = await accessCheck({ ...settings, project: "Nope" }, { header: "Basic eA==" });
  assert.equal(a.project, null);
  assert.deepEqual(a.projectsVisible, ["Payments", "Other"]);
  await assert.rejects(accessCheck({ ...settings, pat: "" }, {}), /no token/);
});

test("only Azure DevOps remotes are permission-checked", () => {
  assert.ok(isAzureDevOpsUrl("https://contoso@dev.azure.com/contoso/Payments/_git/payout-api"));
  assert.ok(isAzureDevOpsUrl("https://contoso.visualstudio.com/Payments/_git/x"));
  assert.ok(!isAzureDevOpsUrl("/tmp/remote.git"));
});

test("work item status: picks state by category and sends a revision-tested patch + comment", async () => {
  const { pickState, updateWorkItem } = await import("../scripts/lib/ado.mjs");
  const basic = [{ name: "To Do", category: "Proposed" }, { name: "Doing", category: "InProgress" }, { name: "Done", category: "Completed" }];
  assert.equal(pickState(basic, "InProgress", "auto"), "Doing");
  assert.equal(pickState(basic, "Resolved", "auto"), null, "Basic has no review state → state unchanged");
  const calls = [];
  let patched = false;
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || "GET", body: opts.body });
    const json = (b) => ({ ok: true, status: 200, headers: new Map([["content-type", "application/json"]]), json: async () => b, text: async () => JSON.stringify(b) });
    if (opts.method === "PATCH") patched = true;
    if (url.includes("/workitems/1?")) return json(patched
      ? { rev: 4, fields: { "System.WorkItemType": "Issue", "System.State": "Doing", "System.Tags": "claude-active; repo:shield.ai" } }
      : { rev: 3, fields: { "System.WorkItemType": "Issue", "System.State": "To Do", "System.Tags": "repo:shield.ai; needs-info" } });
    if (url.includes("/states")) return json({ value: basic });
    return json({});
  };
  const r = await updateWorkItem(settings, 1, { category: "InProgress", addTags: ["claude-active"], removeTags: ["needs-info"], assignTo: "dev@contoso.com", comment: "started" }, { header: "Basic eA==" });
  assert.deepEqual(r, { from: "To Do", to: "Doing", tags: "claude-active; repo:shield.ai", stateChanged: true });
  const patch = JSON.parse(calls.find((c) => c.method === "PATCH").body);
  assert.deepEqual(patch[0], { op: "test", path: "/rev", value: 3 });
  assert.deepEqual(patch[1], { op: "replace", path: "/fields/System.Tags", value: "repo:shield.ai; claude-active" }, "replace, so removed tags disappear");
  assert.ok(patch.some((o) => o.path === "/fields/System.State" && o.value === "Doing"));
  assert.ok(calls.some((c) => c.method === "POST" && c.url.includes("/comments")));
});

test("work item status: a silently ignored update is reported as a failure", async () => {
  const { updateWorkItem } = await import("../scripts/lib/ado.mjs");
  globalThis.fetch = async (url, opts = {}) => {
    const json = (b) => ({ ok: true, status: 200, headers: new Map([["content-type", "application/json"]]), json: async () => b, text: async () => JSON.stringify(b) });
    if (url.includes("/workitems/1?")) return json({ rev: 3, fields: { "System.WorkItemType": "Issue", "System.State": "Doing", "System.Tags": "claude-active; in-review" } });
    if (url.includes("/states")) return json({ value: [{ name: "Doing", category: "InProgress" }] });
    return json({});
  };
  await assert.rejects(updateWorkItem(settings, 1, { removeTags: ["claude-active"] }, { header: "Basic eA==" }), /did not take the update/);
});
