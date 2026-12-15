// Azure DevOps REST, all on the user's one sign-in (lib/signin.mjs). Replaces Microsoft's Azure DevOps MCP:
// one token, no npx, no second sign-in, and only the operations the workflow needs (no merge/approve/complete).
import { sh } from "./git.mjs";
import { getToken } from "./signin.mjs";

const ADO_RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798";
export const NS = {
  git: { id: "2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87", read: 2, contribute: 4, createBranch: 16, pullRequest: 16384 },
  workItems: { id: "83e28ad4-2d72-4ceb-97b0-c7726d5502c3", read: 16, write: 32 },
};
const V = "api-version=7.1";
const enc = encodeURIComponent;

// ---------- auth ----------
export async function authHeader(settings) {
  if (settings.auth === "pat") return settings.pat ? `Basic ${Buffer.from(`:${settings.pat}`).toString("base64")}` : null;
  if (settings.auth === "azcli") {
    const r = sh(process.platform === "win32" ? "az.cmd" : "az", ["account", "get-access-token", "--resource", ADO_RESOURCE, "--query", "accessToken", "-o", "tsv"], { timeout: 30_000 });
    return r.code === 0 && r.out ? `Bearer ${r.out}` : null;
  }
  return `Bearer ${await getToken(settings)}`;
}

/** git config via env (never on the command line or disk) so git uses the same sign-in. */
export async function gitAuthEnv(settings) {
  const header = await authHeader(settings);
  return header ? { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader", GIT_CONFIG_VALUE_0: `Authorization: ${header}` } : {};
}

export function isAzureDevOpsUrl(url) {
  return /^https:\/\/([^/@]+@)?(dev\.azure\.com|[\w-]+\.visualstudio\.com)\//i.test(String(url || ""));
}

// ---------- http ----------
export async function request(method, url, header, body, contentType = "application/json") {
  const res = await fetch(url, {
    method, headers: { Authorization: header, Accept: "application/json", ...(body !== undefined ? { "Content-Type": contentType } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const type = (res.headers.get && res.headers.get("content-type")) || "";
  if (res.status === 203 || type.includes("text/html")) throw Object.assign(new Error("sign-in rejected (got a sign-in page)"), { status: 401 });
  const text = res.text ? await res.text() : JSON.stringify(await res.json());
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error(`not authorized (${res.status}) for ${new URL(url).pathname}`), { status: res.status });
  if (!res.ok) throw Object.assign(new Error(`${method} ${new URL(url).pathname} → ${res.status} ${text.slice(0, 300)}`), { status: res.status });
  return text ? JSON.parse(text) : {};
}
export const get = (url, header) => request("GET", url, header);

/** Small client bound to one organization/project and the user's sign-in. */
export function client(settings, header) {
  const org = `https://dev.azure.com/${enc(settings.org)}`;
  const proj = `${org}/${enc(settings.project)}`;
  const h = async () => {
    header = header || (await authHeader(settings));
    if (!header) throw new Error(`no token available for sign-in method '${settings.auth}'`);
    return header;
  };
  const call = async (method, url, body, ct) => request(method, url, await h(), body, ct);
  return { org, proj, h, call, get: (url) => call("GET", url) };
}

// ---------- identities and mentions ----------
export async function identityFind(settings, email, { header } = {}) {
  const c = client(settings, header);
  const r = await c.get(`https://vssps.dev.azure.com/${enc(settings.org)}/_apis/identities?searchFilter=General&filterValue=${enc(email)}&queryMembership=None&${V}`);
  const id = (r.value || [])[0];
  return id ? { id: id.id, name: id.providerDisplayName || id.customDisplayName || email, email } : null;
}

/** Markdown mention that Azure DevOps turns into a real @mention (notification email). */
export const mention = (identity) => `@<${identity.id}>`;

export async function resolveMentions(settings, emails = [], opts) {
  const out = [];
  for (const e of emails) { const i = await identityFind(settings, e, opts).catch(() => null); if (i) out.push(i); }
  return out;
}

// ---------- board / work items ----------
export async function boardQuery(settings, { wiql, top = 200 }, { header } = {}) {
  const c = client(settings, header);
  const q = await c.call("POST", `${c.proj}/_apis/wit/wiql?$top=${top}&${V}`, { query: wiql });
  const ids = (q.workItems || []).map((w) => w.id).slice(0, top);
  if (!ids.length) return [];
  const fields = ["System.Id", "System.Title", "System.State", "System.Tags", "System.WorkItemType", "System.AssignedTo", "System.CreatedBy", "System.CreatedDate", "System.ChangedDate", "Microsoft.VSTS.Common.Priority"];
  const items = [];
  for (let i = 0; i < ids.length; i += 200) {
    const b = await c.call("POST", `${c.org}/_apis/wit/workitemsbatch?${V}`, { ids: ids.slice(i, i + 200), fields });
    items.push(...(b.value || []));
  }
  return items.map(slimItem);
}

const person = (p) => (p ? { name: p.displayName, email: p.uniqueName } : null);
function slimItem(w) {
  const f = w.fields;
  return {
    id: w.id, rev: w.rev, type: f["System.WorkItemType"], title: f["System.Title"], state: f["System.State"], tags: f["System.Tags"] || "",
    assignedTo: person(f["System.AssignedTo"]), createdBy: person(f["System.CreatedBy"]), createdDate: f["System.CreatedDate"],
    changedDate: f["System.ChangedDate"], priority: f["Microsoft.VSTS.Common.Priority"] ?? null,
  };
}

export async function typeStates(settings, type, { header } = {}) {
  const c = client(settings, header);
  return ((await c.get(`${c.proj}/_apis/wit/workitemtypes/${enc(type)}/states?${V}`)).value || []).map((s) => ({ name: s.name, category: s.category }));
}

export async function workItemGet(settings, id, { header } = {}) {
  const c = client(settings, header);
  const w = await c.get(`${c.proj}/_apis/wit/workitems/${id}?$expand=relations&${V}`);
  const f = w.fields;
  const comments = ((await c.get(`${c.proj}/_apis/wit/workItems/${id}/comments?${V}-preview.4`)).comments || [])
    .map((x) => ({ id: x.id, by: person(x.createdBy), at: x.createdDate, text: String(x.text || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() }));
  const strip = (h) => (h ? String(h).replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim() : "");
  return {
    ...slimItem(w),
    description: strip(f["System.Description"]),
    acceptanceCriteria: strip(f["Microsoft.VSTS.Common.AcceptanceCriteria"] || f["Microsoft.VSTS.TCM.ReproSteps"]),
    areaPath: f["System.AreaPath"], iterationPath: f["System.IterationPath"],
    url: `https://dev.azure.com/${settings.org}/${enc(settings.project)}/_workitems/edit/${id}`,
    states: await typeStates(settings, f["System.WorkItemType"], { header: await c.h() }),
    comments,
  };
}

export async function workItemComment(settings, id, text, { header } = {}) {
  const c = client(settings, header);
  const r = await c.call("POST", `${c.proj}/_apis/wit/workItems/${id}/comments?format=markdown&${V}-preview.4`, { text });
  return { id: r.id };
}

/** Pick the target state by process category, never by hard-coded name. */
export function pickState(states, category, override) {
  if (override && override !== "auto") return states.find((s) => s.name === override)?.name || null;
  return states.find((s) => s.category === category)?.name || null;
}
const splitTags = (t) => String(t || "").split(";").map((x) => x.trim()).filter(Boolean);

/**
 * Update a work item: state of `category` (if the process has one), tags, assignee, then a comment.
 * Revision-tested, tags replaced (ADO merges on "add"), and read back — a silently ignored update is an error.
 */
export async function updateWorkItem(settings, id, { category, stateOverride, addTags = [], removeTags = [], assignTo, comment }, { header } = {}) {
  const c = client(settings, header);
  const wi = await c.get(`${c.proj}/_apis/wit/workitems/${id}?${V}`);
  const f = wi.fields;
  const states = category ? await typeStates(settings, f["System.WorkItemType"], { header: await c.h() }) : [];
  const target = category ? pickState(states, category, stateOverride) : null;
  const tags = splitTags(f["System.Tags"]).filter((t) => !removeTags.map((x) => x.toLowerCase()).includes(t.toLowerCase()));
  for (const t of addTags) if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
  const ops = [{ op: "test", path: "/rev", value: wi.rev }, { op: f["System.Tags"] ? "replace" : "add", path: "/fields/System.Tags", value: tags.join("; ") }];
  if (target && target !== f["System.State"]) ops.push({ op: "add", path: "/fields/System.State", value: target });
  if (assignTo) ops.push({ op: "add", path: "/fields/System.AssignedTo", value: assignTo });
  await c.call("PATCH", `${c.proj}/_apis/wit/workitems/${id}?${V}`, ops, "application/json-patch+json");
  const after = (await c.get(`${c.proj}/_apis/wit/workitems/${id}?${V}`)).fields;
  const norm = (t) => splitTags(t).map((x) => x.toLowerCase()).sort().join(";");
  const wantState = target || f["System.State"];
  if (after["System.State"] !== wantState || norm(after["System.Tags"]) !== norm(tags.join(";"))) {
    throw new Error(`ticket #${id} did not take the update: state ${after["System.State"]} (wanted ${wantState}), tags "${after["System.Tags"] || ""}" (wanted "${tags.join("; ")}")`);
  }
  if (comment) await workItemComment(settings, id, comment, { header: await c.h() });
  return { from: f["System.State"], to: after["System.State"], tags: after["System.Tags"] || "", stateChanged: after["System.State"] !== f["System.State"] };
}

// ---------- repositories and pull requests ----------
export async function repoList(settings, { header } = {}) {
  const c = client(settings, header);
  return ((await c.get(`${c.proj}/_apis/git/repositories?${V}`)).value || []).map((r) => ({ name: r.name, id: r.id, remoteUrl: r.remoteUrl, webUrl: r.webUrl, defaultBranch: r.defaultBranch || null, empty: !r.defaultBranch }));
}

/** First commit (README) for an empty repository, so branches and PRs have a target. */
export async function repoInitialize(settings, repo, { readme, branch = "main" }, { header } = {}) {
  const c = client(settings, header);
  const r = await c.call("POST", `${c.proj}/_apis/git/repositories/${enc(repo)}/pushes?${V}`, {
    refUpdates: [{ name: `refs/heads/${branch}`, oldObjectId: "0000000000000000000000000000000000000000" }],
    commits: [{ comment: "Initialize repository", changes: [{ changeType: "add", item: { path: "/README.md" }, newContent: { content: readme, contentType: "rawtext" } }] }],
  });
  return { pushId: r.pushId, commit: r.commits?.[0]?.commitId, branch: `refs/heads/${branch}` };
}

export async function prList(settings, repo, { sourceRefName, status = "active" } = {}, { header } = {}) {
  const c = client(settings, header);
  const q = new URLSearchParams({ "searchCriteria.status": status, ...(sourceRefName ? { "searchCriteria.sourceRefName": sourceRefName } : {}) });
  return ((await c.get(`${c.proj}/_apis/git/repositories/${enc(repo)}/pullrequests?${q}&${V}`)).value || [])
    .map((p) => ({ id: p.pullRequestId, title: p.title, isDraft: p.isDraft, status: p.status, source: p.sourceRefName, target: p.targetRefName, createdBy: person(p.createdBy) }));
}

export const prUrl = (settings, repo, id) => `https://dev.azure.com/${settings.org}/${enc(settings.project)}/_git/${enc(repo)}/pullrequest/${id}`;

/** Always a draft; linked to the work item; reviewers added (they are @mentioned separately — drafts send no review emails). */
export async function prCreate(settings, repo, { sourceRefName, targetRefName, title, description, workItemId, reviewerIds = [] }, { header } = {}) {
  const c = client(settings, header);
  const p = await c.call("POST", `${c.proj}/_apis/git/repositories/${enc(repo)}/pullrequests?${V}`, {
    sourceRefName, targetRefName, title, description: description.slice(0, 3900), isDraft: true,
    workItemRefs: workItemId ? [{ id: String(workItemId) }] : [], reviewers: reviewerIds.map((id) => ({ id })),
  });
  return { id: p.pullRequestId, url: prUrl(settings, repo, p.pullRequestId), isDraft: p.isDraft };
}

export async function prComment(settings, repo, prId, content, { header } = {}) {
  const c = client(settings, header);
  const t = await c.call("POST", `${c.proj}/_apis/git/repositories/${enc(repo)}/pullRequests/${prId}/threads?${V}`, { comments: [{ content, commentType: 1 }], status: "active" });
  return { threadId: t.id };
}

export async function prThreads(settings, repo, prId, { header } = {}) {
  const c = client(settings, header);
  return ((await c.get(`${c.proj}/_apis/git/repositories/${enc(repo)}/pullRequests/${prId}/threads?${V}`)).value || [])
    .filter((t) => !t.isDeleted && (t.comments || []).some((x) => x.commentType === "text"))
    .map((t) => ({ id: t.id, status: t.status, file: t.threadContext?.filePath || null, line: t.threadContext?.rightFileStart?.line || null,
      comments: t.comments.filter((x) => x.commentType === "text").map((x) => ({ by: person(x.author), at: x.publishedDate, text: x.content })) }));
}

export async function prReply(settings, repo, prId, threadId, content, { header } = {}) {
  const c = client(settings, header);
  const r = await c.call("POST", `${c.proj}/_apis/git/repositories/${enc(repo)}/pullRequests/${prId}/threads/${threadId}/comments?${V}`, { content, parentCommentId: 1, commentType: 1 });
  return { commentId: r.id };
}

export async function prGet(settings, repo, prId, { header } = {}) {
  const c = client(settings, header);
  const p = await c.get(`${c.proj}/_apis/git/repositories/${enc(repo)}/pullrequests/${prId}?${V}`);
  const wis = await c.get(`${c.proj}/_apis/git/repositories/${enc(repo)}/pullRequests/${prId}/workitems?${V}`);
  return { id: p.pullRequestId, title: p.title, isDraft: p.isDraft, status: p.status, source: p.sourceRefName, target: p.targetRefName, workItems: (wis.value || []).map((w) => Number(w.id)), url: prUrl(settings, repo, p.pullRequestId) };
}

// ---------- access verification ----------
async function hasPermission(c, ns, bit, tokens) {
  if (!tokens.length) return [];
  const q = new URLSearchParams({ tokens: tokens.join(","), delimiter: ",", alwaysAllowAdministrators: "false" });
  return (await c.get(`${c.org}/_apis/permissions/${ns}/${bit}?${q}&${V}`)).value || [];
}

/** What the signed-in user can see and do. Read-only. */
export async function accessCheck(settings, { header } = {}) {
  const c = client(settings, header);
  const conn = await c.get(`${c.org}/_apis/connectionData`);
  const u = conn.authenticatedUser || {};
  if (!u.id || /anonymous/i.test(u.providerDisplayName || "")) throw new Error("signed in anonymously — the organization did not accept the sign-in");
  const identity = { id: u.id, name: u.providerDisplayName, account: u.properties?.Account?.$value || null };
  const projects = (await c.get(`${c.org}/_apis/projects?$top=500&${V}`)).value || [];
  const project = projects.find((p) => p.name.toLowerCase() === String(settings.project).toLowerCase());
  const result = {
    identity, organization: settings.org,
    emailMatches: settings.email ? String(identity.account || "").toLowerCase() === settings.email.toLowerCase() : null,
    projectsVisible: projects.map((p) => p.name), project: project ? { name: project.name, id: project.id } : null,
    workItems: null, repos: [], checkedAt: new Date().toISOString(),
  };
  if (!project) return result;
  const area = await c.get(`${c.proj}/_apis/wit/classificationnodes/areas?${V}`);
  const areaToken = [`vstfs:///Classification/Node/${area.identifier}`];
  const [wRead] = await hasPermission(c, NS.workItems.id, NS.workItems.read, areaToken);
  const [wWrite] = await hasPermission(c, NS.workItems.id, NS.workItems.write, areaToken);
  result.workItems = { read: !!wRead, write: !!wWrite };
  const repos = (await c.get(`${c.proj}/_apis/git/repositories?${V}`)).value || [];
  const tokens = repos.map((r) => `repoV2/${project.id}/${r.id}`);
  const perms = {};
  for (const key of ["read", "contribute", "createBranch", "pullRequest"]) perms[key] = await hasPermission(c, NS.git.id, NS.git[key], tokens);
  const allow = (settings.config.allowed_repos || []).map((x) => x.toLowerCase());
  result.repos = repos.map((r, i) => {
    const x = {
      name: r.name, id: r.id, remoteUrl: r.remoteUrl, defaultBranch: r.defaultBranch || null, empty: !r.defaultBranch,
      read: !!perms.read[i], contribute: !!perms.contribute[i], createBranch: !!perms.createBranch[i], pullRequest: !!perms.pullRequest[i],
      allowedByPolicy: !allow.length || allow.includes(r.name.toLowerCase()),
    };
    x.canDeliver = x.read && x.contribute && x.createBranch && x.pullRequest && x.allowedByPolicy;
    return x;
  });
  return result;
}

// ---------- process: add an "In Review" state ----------
/**
 * Make sure the project's process has a review state (category Resolved) on the given work item types.
 * System processes cannot be changed, so an inherited process is created first. Needs Project Collection Admin.
 */
export async function processAddReviewState(settings, { stateName = "In Review", types = ["Issue"] }, { header } = {}) {
  const c = client(settings, header);
  const steps = [];
  const projects = (await c.get(`${c.org}/_apis/projects?$top=500&${V}`)).value || [];
  const project = projects.find((p) => p.name.toLowerCase() === settings.project.toLowerCase());
  if (!project) throw new Error(`project ${settings.project} not found`);
  const props = await c.get(`${c.org}/_apis/projects/${project.id}/properties?${V}-preview.1`);
  const currentTypeId = (props.value || []).find((p) => p.name === "System.ProcessTemplateType")?.value;
  const processes = (await c.get(`${c.org}/_apis/work/processes?$expand=projects&${V}`)).value || [];
  let proc = processes.find((p) => p.typeId === currentTypeId);
  if (!proc) throw new Error("could not find the project's process");
  steps.push(`project uses process "${proc.name}" (${proc.customizationType})`);
  if (proc.customizationType === "system") {
    const name = `${proc.name} with Review`;
    const existing = processes.find((p) => p.name === name);
    proc = existing || (await c.call("POST", `${c.org}/_apis/work/processes?${V}`, { name, parentProcessTypeId: proc.typeId, description: "Adds an In Review state (created by the ipayout plugin)" }));
    steps.push(existing ? `using existing inherited process "${name}"` : `created inherited process "${name}"`);
  }
  const pid = proc.typeId;
  const wits = (await c.get(`${c.org}/_apis/work/processes/${pid}/workitemtypes?${V}`)).value || [];
  for (const typeName of types) {
    let wit = wits.find((w) => w.name === typeName);
    if (!wit) { steps.push(`no work item type "${typeName}" — skipped`); continue; }
    if (wit.customization === "system") {
      wit = await c.call("POST", `${c.org}/_apis/work/processes/${pid}/workitemtypes?${V}`, { inheritsFrom: wit.referenceName, color: wit.color, icon: wit.icon, isDisabled: false });
      steps.push(`made "${typeName}" customizable`);
    }
    const states = (await c.get(`${c.org}/_apis/work/processes/${pid}/workItemTypes/${wit.referenceName}/states?${V}`)).value || [];
    if (states.some((s) => s.name === stateName)) { steps.push(`"${typeName}" already has "${stateName}"`); continue; }
    await c.call("POST", `${c.org}/_apis/work/processes/${pid}/workItemTypes/${wit.referenceName}/states?${V}`, { name: stateName, color: "0078d4", stateCategory: "Resolved" });
    steps.push(`added state "${stateName}" (category Resolved) to "${typeName}"`);
  }
  const projectSwitched = proc.typeId === currentTypeId;
  return {
    process: proc.name, processId: pid, projectSwitched, steps,
    nextStep: projectSwitched ? null
      : `Switch the project once: Organization settings → Process → "${proc.name}" → Projects → Change process → ${settings.project}. Link: https://dev.azure.com/${settings.org}/_settings/process. Then run /ipayout:admin again.`,
  };
}
