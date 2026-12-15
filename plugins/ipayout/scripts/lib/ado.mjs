// Direct Azure DevOps REST reads used for access verification (identity + effective permissions).
// The token comes from the user's own sign-in and never leaves this process:
//   pat     -> the PAT from the plugin's keychain option
//   azcli   -> `az account get-access-token`
//   browser -> Microsoft browser sign-in (lib/signin.mjs), same account as the Azure DevOps MCP
import { sh } from "./git.mjs";
import { getToken } from "./signin.mjs";

const ADO_RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798";
export const NS = {
  git: { id: "2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87", read: 2, contribute: 4, createBranch: 16, pullRequest: 16384 },
  workItems: { id: "83e28ad4-2d72-4ceb-97b0-c7726d5502c3", read: 16, write: 32 },
};

export async function authHeader(settings) {
  if (settings.auth === "pat") return settings.pat ? `Basic ${Buffer.from(`:${settings.pat}`).toString("base64")}` : null;
  if (settings.auth === "azcli") {
    const r = sh(process.platform === "win32" ? "az.cmd" : "az",
      ["account", "get-access-token", "--resource", ADO_RESOURCE, "--query", "accessToken", "-o", "tsv"], { timeout: 30_000 });
    return r.code === 0 && r.out ? `Bearer ${r.out}` : null;
  }
  return `Bearer ${await getToken(settings)}`;
}

/** git config via env (never on the command line) so git uses the same Azure DevOps sign-in. */
export async function gitAuthEnv(settings) {
  const header = await authHeader(settings);
  if (!header) return {};
  return { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader", GIT_CONFIG_VALUE_0: `Authorization: ${header}` };
}

export function isAzureDevOpsUrl(url) {
  return /^https:\/\/([^/@]+@)?(dev\.azure\.com|[\w-]+\.visualstudio\.com)\//i.test(String(url || ""));
}

export async function get(url, header) {
  const res = await fetch(url, { headers: { Authorization: header, Accept: "application/json" } });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error(`not authorized (${res.status}) for ${new URL(url).pathname}`), { status: res.status });
  if (res.status === 203 || (res.headers.get("content-type") || "").includes("text/html")) throw Object.assign(new Error("sign-in rejected (got a sign-in page)"), { status: 401 });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} for ${new URL(url).pathname}`), { status: res.status });
  return res.json();
}

async function hasPermission(base, header, ns, bit, tokens) {
  if (!tokens.length) return [];
  const q = new URLSearchParams({ tokens: tokens.join(","), delimiter: ",", alwaysAllowAdministrators: "false", "api-version": "7.1" });
  const r = await get(`${base}/_apis/permissions/${ns}/${bit}?${q}`, header);
  return r.value || [];
}

/**
 * What the signed-in user can see and do. Read-only.
 * @returns {Promise<{identity, project, workItems, repos[], allowedByPolicy, checkedAt}>}
 */
export async function accessCheck(settings, { header } = {}) {
  header = header || (await authHeader(settings));
  if (!header) throw new Error(`no token available for sign-in method '${settings.auth}'`);
  const base = `https://dev.azure.com/${encodeURIComponent(settings.org)}`;
  const conn = await get(`${base}/_apis/connectionData`, header);
  const u = conn.authenticatedUser || {};
  const identity = { id: u.id, name: u.providerDisplayName, account: u.properties?.Account?.$value || null };
  if (!u.id || /anonymous/i.test(u.providerDisplayName || "")) throw new Error("signed in anonymously — the organization did not accept the sign-in");

  const projects = (await get(`${base}/_apis/projects?api-version=7.1&$top=500`, header)).value || [];
  const project = projects.find((p) => p.name.toLowerCase() === String(settings.project).toLowerCase());
  const result = {
    identity, organization: settings.org,
    emailMatches: settings.email ? String(identity.account || "").toLowerCase() === settings.email.toLowerCase() : null,
    projectsVisible: projects.map((p) => p.name),
    project: project ? { name: project.name, id: project.id } : null,
    workItems: null, repos: [], checkedAt: new Date().toISOString(),
  };
  if (!project) return result;
  const pbase = `${base}/${encodeURIComponent(project.name)}`;

  const area = await get(`${pbase}/_apis/wit/classificationnodes/areas?api-version=7.1`, header);
  const areaToken = [`vstfs:///Classification/Node/${area.identifier}`];
  const [wRead] = await hasPermission(base, header, NS.workItems.id, NS.workItems.read, areaToken);
  const [wWrite] = await hasPermission(base, header, NS.workItems.id, NS.workItems.write, areaToken);
  result.workItems = { read: !!wRead, write: !!wWrite };

  const repos = (await get(`${pbase}/_apis/git/repositories?api-version=7.1`, header)).value || [];
  const tokens = repos.map((r) => `repoV2/${project.id}/${r.id}`);
  const perms = {};
  for (const key of ["read", "contribute", "createBranch", "pullRequest"]) perms[key] = await hasPermission(base, header, NS.git.id, NS.git[key], tokens);
  const allow = settings.config.allowed_repos || [];
  result.repos = repos.map((r, i) => ({
    name: r.name, id: r.id, remoteUrl: r.remoteUrl, defaultBranch: r.defaultBranch || null,
    read: !!perms.read[i], contribute: !!perms.contribute[i], createBranch: !!perms.createBranch[i], pullRequest: !!perms.pullRequest[i],
    allowedByPolicy: !allow.length || allow.map((x) => x.toLowerCase()).includes(r.name.toLowerCase()),
  }));
  result.repos.forEach((r) => { r.canDeliver = r.read && r.contribute && r.createBranch && r.pullRequest && r.allowedByPolicy; });
  return result;
}

// ---------- work item status updates (done by the factory itself, so they cannot be skipped) ----------
async function send(method, url, header, body, contentType = "application/json") {
  const res = await fetch(url, { method, headers: { Authorization: header, "Content-Type": contentType, Accept: "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${new URL(url).pathname} → ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

/** Pick the target state by process category, never by hard-coded name. */
export function pickState(states, category, override) {
  if (override && override !== "auto") return states.find((s) => s.name === override)?.name || null;
  return states.find((s) => s.category === category)?.name || null;
}

const splitTags = (t) => String(t || "").split(";").map((x) => x.trim()).filter(Boolean);

/**
 * Update a work item: move to the state of `category` (if the process has one), set tags, assignee, comment.
 * Uses a revision test so a concurrent change is detected instead of overwritten.
 */
export async function updateWorkItem(settings, id, { category, stateOverride, addTags = [], removeTags = [], assignTo, comment }, { header } = {}) {
  header = header || (await authHeader(settings));
  const pbase = `https://dev.azure.com/${encodeURIComponent(settings.org)}/${encodeURIComponent(settings.project)}`;
  const wi = await get(`${pbase}/_apis/wit/workitems/${id}?api-version=7.1`, header);
  const f = wi.fields;
  const states = (await get(`${pbase}/_apis/wit/workitemtypes/${encodeURIComponent(f["System.WorkItemType"])}/states?api-version=7.1`, header)).value || [];
  const target = category ? pickState(states, category, stateOverride) : null;
  const tags = splitTags(f["System.Tags"]).filter((t) => !removeTags.map((x) => x.toLowerCase()).includes(t.toLowerCase()));
  for (const t of addTags) if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
  // "add" on System.Tags only merges new tags in; "replace" is needed so removed tags really disappear.
  const tagOp = f["System.Tags"] ? "replace" : "add";
  const ops = [{ op: "test", path: "/rev", value: wi.rev }, { op: tagOp, path: "/fields/System.Tags", value: tags.join("; ") }];
  if (target && target !== f["System.State"]) ops.push({ op: "add", path: "/fields/System.State", value: target });
  if (assignTo) ops.push({ op: "add", path: "/fields/System.AssignedTo", value: assignTo });
  await send("PATCH", `${pbase}/_apis/wit/workitems/${id}?api-version=7.1`, header, ops, "application/json-patch+json");
  // Read back and verify — never report an update that did not really happen.
  const after = (await get(`${pbase}/_apis/wit/workitems/${id}?api-version=7.1`, header)).fields;
  const norm = (t) => splitTags(t).map((x) => x.toLowerCase()).sort().join(";");
  const wantState = target || f["System.State"];
  if (after["System.State"] !== wantState || norm(after["System.Tags"]) !== norm(tags.join(";"))) {
    throw new Error(`ticket #${id} did not take the update: state ${after["System.State"]} (wanted ${wantState}), tags "${after["System.Tags"] || ""}" (wanted "${tags.join("; ")}")`);
  }
  if (comment) await send("POST", `${pbase}/_apis/wit/workItems/${id}/comments?format=markdown&api-version=7.1-preview.4`, header, { text: comment });
  return { from: f["System.State"], to: after["System.State"], tags: after["System.Tags"] || "", stateChanged: after["System.State"] !== f["System.State"] };
}
