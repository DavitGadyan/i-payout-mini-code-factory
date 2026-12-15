// Direct Azure DevOps REST reads used for access verification (identity + effective permissions).
// The token comes from the user's own sign-in and never leaves this process:
//   pat     -> the PAT from the plugin's keychain option
//   azcli   -> `az account get-access-token`
//   browser -> `git credential fill` (Git Credential Manager's Microsoft sign-in, or the OS keychain)
import { sh } from "./git.mjs";

const ADO_RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798";
export const NS = {
  git: { id: "2e9eb7ed-3c0a-47d4-87c1-0ffdd275fd87", read: 2, contribute: 4, createBranch: 16, pullRequest: 16384 },
  workItems: { id: "83e28ad4-2d72-4ceb-97b0-c7726d5502c3", read: 16, write: 32 },
};

export function authHeader(settings) {
  if (settings.auth === "pat") return settings.pat ? `Basic ${Buffer.from(`:${settings.pat}`).toString("base64")}` : null;
  if (settings.auth === "azcli") {
    const r = sh(process.platform === "win32" ? "az.cmd" : "az",
      ["account", "get-access-token", "--resource", ADO_RESOURCE, "--query", "accessToken", "-o", "tsv"], { timeout: 30_000 });
    return r.code === 0 && r.out ? `Bearer ${r.out}` : null;
  }
  const r = sh("git", ["credential", "fill"], { input: `protocol=https\nhost=dev.azure.com\npath=${settings.org}\n\n`, timeout: 120_000 });
  const pw = /^password=(.*)$/m.exec(r.out)?.[1];
  if (r.code !== 0 || !pw) return null;
  return pw.startsWith("eyJ") ? `Bearer ${pw}` : `Basic ${Buffer.from(`:${pw}`).toString("base64")}`;
}

export function isAzureDevOpsUrl(url) {
  return /^https:\/\/([^/@]+@)?(dev\.azure\.com|[\w-]+\.visualstudio\.com)\//i.test(String(url || ""));
}

async function get(url, header) {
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
export async function accessCheck(settings, { header = authHeader(settings) } = {}) {
  if (!header) {
    throw new Error(settings.auth === "browser"
      ? "no git sign-in for dev.azure.com yet. Install Git Credential Manager and sign in once (it opens a browser), or use Sign-in method = pat"
      : `no token available for sign-in method '${settings.auth}'`);
  }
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
