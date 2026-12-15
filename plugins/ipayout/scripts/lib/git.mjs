// Narrow git + check helpers used by the factory MCP server. No shell for git (argument arrays only).
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export function sh(cmd, args, { cwd, env, timeout = 120_000, input } = {}) {
  const r = spawnSync(cmd, args, {
    cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env }, timeout, input, encoding: "utf8",
    shell: false, maxBuffer: 32 * 1024 * 1024,
  });
  return { code: r.status ?? (r.error ? 127 : 1), out: (r.stdout || "").trim(), err: (r.stderr || r.error?.message || "").trim() };
}

export function git(args, opts) {
  return sh("git", args, opts);
}

export function mustGit(args, opts) {
  const r = git(args, opts);
  if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.err || r.out}`);
  return r.out;
}

const norm = (u) => decodeURIComponent(String(u || "")).toLowerCase().replace(/^https?:\/\/[^@/]*@/, "https://").replace(/\.git$/, "").replace(/\/$/, "");

/** Remote name in `dir` that points at `remoteUrl` (or ends with /_git/<repo>), else null. */
export function matchingRemote(dir, remoteUrl, repoName) {
  if (!existsSync(join(dir, ".git"))) return null;
  const r = git(["remote", "-v"], { cwd: dir });
  for (const line of r.out.split("\n")) {
    const [name, url] = line.split(/\s+/);
    if (!url) continue;
    if (norm(url) === norm(remoteUrl) || norm(url).endsWith(`/_git/${String(repoName).toLowerCase()}`)) return name;
  }
  return null;
}

export const slugify = (s) =>
  String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "change";

/**
 * Find or clone the repository inside the approved workspace root and create an isolated worktree on the
 * task branch. The user's own checkout (and any uncommitted work in it) is never touched.
 */
export function prepareWorkspace({ settings, run, repo, remoteUrl, defaultBranch, branch: wanted, authEnv = {} }) {
  const root = resolve(settings.workspaceRoot);
  mkdirSync(root, { recursive: true });
  let mainPath = null;
  let remote = matchingRemote(root, remoteUrl, repo);
  if (remote) mainPath = root;
  else {
    const candidate = join(root, repo);
    remote = matchingRemote(candidate, remoteUrl, repo);
    if (remote) mainPath = candidate;
    else if (existsSync(candidate)) throw new Error(`${candidate} exists but is not a clone of ${remoteUrl}. Move it away or open the workspace elsewhere.`);
    else {
      mustGit(["clone", remoteUrl, candidate], { cwd: root, env: authEnv, timeout: 600_000 });
      mainPath = candidate;
      remote = "origin";
    }
  }
  const base = String(defaultBranch || "refs/heads/main").replace(/^refs\/heads\//, "");
  mustGit(["fetch", remote, base], { cwd: mainPath, env: authEnv, timeout: 300_000 });

  const branch = String(wanted || `${settings.config.branch_prefix}${run.workItemId}-${slugify(run.title)}`).replace(/^refs\/heads\//, "");
  if (settings.config.protected_branches.includes(branch) || !branch.startsWith(settings.config.branch_prefix)) {
    throw new Error(`branch must start with ${settings.config.branch_prefix} and not be protected: ${branch}`);
  }
  const worktree = join(root, ".ipayout", "worktrees", branch.slice(settings.config.branch_prefix.length));

  // keep worktrees out of `git status` of the user's checkouts
  for (const dir of new Set([mainPath, root])) {
    const ex = join(dir, ".git", "info", "exclude");
    if (existsSync(join(dir, ".git")) && !(existsSync(ex) && readFileSync(ex, "utf8").includes(".ipayout/"))) {
      mkdirSync(join(dir, ".git", "info"), { recursive: true });
      appendFileSync(ex, "\n.ipayout/\n");
    }
  }

  let reused = false;
  if (existsSync(worktree)) {
    reused = true; // idempotent: resume the same worktree
  } else {
    mkdirSync(join(root, ".ipayout", "worktrees"), { recursive: true });
    const remoteHas = git(["ls-remote", "--heads", remote, branch], { cwd: mainPath, env: authEnv, timeout: 60_000 }).out;
    const localHas = git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], { cwd: mainPath }).code === 0;
    if (localHas) mustGit(["worktree", "add", worktree, branch], { cwd: mainPath });
    else if (remoteHas) {
      mustGit(["fetch", remote, `${branch}:${branch}`], { cwd: mainPath, env: authEnv, timeout: 300_000 });
      mustGit(["worktree", "add", worktree, branch], { cwd: mainPath });
    } else mustGit(["worktree", "add", "-b", branch, worktree, `${remote}/${base}`], { cwd: mainPath });
  }
  return { mainPath, worktree, branch, base, remote, remoteUrl, repo, reused };
}

/** Allowlisted checks: `.ipayout.json` on the default branch (cannot be changed by the ticket) + checks in the approved plan. */
export function allowedChecks(run) {
  const ws = run.workspace;
  const fromRepo = git(["show", `${ws.remote}/${ws.base}:.ipayout.json`], { cwd: ws.mainPath });
  let checks = [];
  if (fromRepo.code === 0) {
    try { checks = JSON.parse(fromRepo.out).checks || []; } catch { /* ignore bad file */ }
  }
  for (const c of run.plan?.checks || []) if (!checks.some((x) => x.run === c.run && (x.cwd || "") === (c.cwd || ""))) checks.push(c);
  return checks.map((c, i) => ({ name: c.name || `check-${i + 1}`, run: c.run, cwd: c.cwd || "", timeout: c.timeout }));
}

export function runCheck(run, check, { timeoutSeconds, outputChars }) {
  const cwd = resolve(run.workspace.worktree, check.cwd || ".");
  if (!cwd.startsWith(run.workspace.worktree)) throw new Error(`check cwd escapes the worktree: ${check.cwd}`);
  const started = Date.now();
  const isWin = process.platform === "win32";
  const r = sh(isWin ? "cmd.exe" : "/bin/sh", isWin ? ["/d", "/s", "/c", check.run] : ["-c", check.run], {
    cwd, timeout: (check.timeout || timeoutSeconds) * 1000,
  });
  const output = `${r.out}\n${r.err}`.trim();
  return {
    name: check.name, command: check.run, cwd: check.cwd, exitCode: r.code, passed: r.code === 0,
    durationMs: Date.now() - started, at: new Date().toISOString(),
    output: output.length > outputChars ? `…${output.slice(-outputChars)}` : output,
  };
}

export function diff(run, { stat = false, exclude = [] } = {}) {
  const ws = run.workspace;
  git(["add", "-A", "--intent-to-add"], { cwd: ws.worktree });
  const spec = exclude.length ? ["--", ".", ...exclude.map((e) => `:(exclude)${e}`)] : [];
  const args = ["diff", `${ws.remote}/${ws.base}`, ...(stat ? ["--stat"] : []), ...spec];
  return mustGit(args, { cwd: ws.worktree });
}

export function changedFiles(run) {
  const ws = run.workspace;
  git(["add", "-A", "--intent-to-add"], { cwd: ws.worktree });
  return mustGit(["diff", "--name-only", `${ws.remote}/${ws.base}`], { cwd: ws.worktree }).split("\n").filter(Boolean);
}

export function currentBranch(dir) {
  return git(["rev-parse", "--abbrev-ref", "HEAD"], { cwd: dir }).out;
}

export const stripRef = (r) => String(r || "").replace(/^refs\/heads\//, "");

/** First commit (README) for an empty remote repository, pushed with the user's own git sign-in. */
export function initializeRepo({ settings, remoteUrl, readme, author, branch = "main" }) {
  const dir = mkdtempSync(join(settings.dataDir, "init-"));
  const who = author?.email ? ["-c", `user.name=${author.name || author.email}`, "-c", `user.email=${author.email}`] : [];
  mustGit(["init", "-q", "-b", branch], { cwd: dir });
  writeFileSync(join(dir, "README.md"), readme);
  mustGit(["add", "README.md"], { cwd: dir });
  mustGit([...who, "commit", "-q", "-m", "Initialize repository"], { cwd: dir });
  mustGit(["push", remoteUrl, `${branch}:refs/heads/${branch}`], { cwd: dir, timeout: 300_000 });
  const commit = mustGit(["rev-parse", "HEAD"], { cwd: dir });
  rmSync(dir, { recursive: true, force: true });
  return { branch: `refs/heads/${branch}`, commit };
}
