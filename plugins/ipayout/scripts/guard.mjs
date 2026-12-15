#!/usr/bin/env node
// i-payout safety guard for Claude Code (PreToolUse hook).
// Reads the hook JSON on stdin. Exit 2 + stderr = block the tool call. Exit 0 = allow.
// Node only (no Python needed), so it runs the same on Windows and macOS.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadSettings } from "./lib/settings.mjs";
import { EDITABLE, RunStore } from "./lib/runs.mjs";

const PROTECTED = ["main", "master", "develop", "release"];

const SECRET_PATTERNS = [
  [/-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/, "private key"],
  [/AKIA[0-9A-Z]{16}/, "AWS access key"],
  [/AccountKey=[A-Za-z0-9+/=]{40,}/, "Azure storage account key"],
  [/SharedAccessKey=[A-Za-z0-9+/=]{30,}/, "Azure shared access key"],
  [/(?:Password|Pwd)=[^;"'\s]{6,};/i, "connection string password"],
  [/xox[baprs]-[0-9A-Za-z-]{10,}/, "Slack token"],
  [/gh[pousr]_[A-Za-z0-9]{36,}/, "GitHub token"],
  [/sk-ant-[A-Za-z0-9_-]{20,}/, "Anthropic API key"],
  [/sk-[A-Za-z0-9]{32,}/, "API secret key"],
];

function block(reason) {
  process.stderr.write(`Blocked by i-payout guard: ${reason}\n`);
  process.exit(2);
}

export function checkBash(cmd) {
  const c = cmd.replace(/\s+/g, " ");
  if (/\bgit\b[^|;&]*\bpush\b[^|;&]*(\s--force\b|\s-f\b|\s--force-with-lease\b|\s\+\S)/.test(c))
    return "force push is not allowed";
  const push = c.match(/\bgit\b[^|;&]*\bpush\b([^|;&]*)/);
  if (push) {
    const args = push[1];
    for (const b of PROTECTED) {
      const re = new RegExp(`(^|[\\s:/])${b}(\\s|$)`);
      if (re.test(args)) return `push to protected branch '${b}' — push a ticket/<id>-<slug> branch and open a draft PR`;
    }
    if (/--(all|mirror|delete)\b|\s:\S/.test(args)) return "bulk or deleting push is not allowed";
  }
  if (/\bgit\b[^|;&]*\breset\b[^|;&]*--hard\b[^|;&]*origin\/(main|master|develop)/.test(c))
    return "hard reset onto a protected branch is not allowed";
  if (/\bgit\b[^|;&]*\b(merge|rebase)\b[^|;&]*\b(main|master|develop)\b/.test(c) && /\bgit\b[^|;&]*\bpush\b/.test(c))
    return "merging into a protected branch is not allowed";
  if (/(^|[\s;&|(])(curl|wget|Invoke-WebRequest|iwr|Invoke-RestMethod|irm|nc|ncat|telnet|scp|sftp)(\s|$)/.test(c))
    return "network commands are blocked (ticket text may try to exfiltrate data). Use the Azure DevOps tools";
  if (/\baz\s+repos\s+pr\s+(update|set-vote)\b/.test(c) || /\baz\s+devops\s+invoke\b/.test(c))
    return "changing PR status through the az CLI is not allowed";
  if (/\brm\s+-[a-z]*r[a-z]*f?[a-z]*\s+(\/|~|\$HOME|\.\.)(\s|$|\/)/.test(c)) return "recursive delete outside the repo";
  if (/(^|\s)(cat|type|less|more|head|tail)\s+[^|;&]*(\.ssh\/|\.azure\/|\.git-credentials|id_rsa|\.npmrc)/.test(c))
    return "reading credential files is not allowed";
  return null;
}

export function checkContent(text) {
  for (const [re, name] of SECRET_PATTERNS) if (re.test(text)) return `content looks like a ${name}. Use a secret store or environment variable`;
  return null;
}

export function checkAdo(tool, input) {
  const name = tool.split("__").pop();
  if (name === "repo_pull_request_write") {
    const a = input.action;
    if (a === "vote" || a === "update_reviewers" && input.reviewerAction === "vote") return "approving/voting on PRs is human-only";
    if (a === "create" && input.isDraft !== true) return "PRs must be created as drafts (isDraft: true)";
    if (a === "update") {
      if (input.status && input.status !== "active") return "completing or abandoning PRs is human-only";
      if (input.autoComplete) return "auto-complete is not allowed";
      if (input.isDraft === false) return "publishing a draft PR is human-only";
    }
    if (input.bypassPolicy) return "bypassing branch policies is not allowed";
  }
  if (name === "repo_file_write") return "write code through local git on a ticket branch, not the Repos file API";
  if (name === "repo_create_branch" && PROTECTED.includes(String(input.branchName || "").replace(/^refs\/heads\//, "")))
    return "creating protected branches is not allowed";
  if (name === "wit_work_item_write" && input.action === "create" && input.items?.length > 5)
    return "bulk ticket creation is not allowed";
  return null;
}

// ---------- workflow gates (AI Software Factory spec: AT-05, AT-06, AT-11, section 10.3) ----------
const GIT_WRITE = /\bgit\b[^|;&]*\b(commit|push|merge|rebase|reset|checkout|switch|worktree|stash|clean|cherry-pick|revert|am|tag)\b|\bgit\b[^|;&]*\bbranch\b[^|;&]*\s-[dDmM]\b/;
const SHELL_WRITE = /(^|[^>])>{1,2}(?!&)|\btee\b|\bsed\s+-i|\b(rm|mv|cp|touch|truncate|mkdir)\s/;

/** Returns a block reason, or null. `ask` results are returned as {ask: reason}. */
export function checkGates({ tool, input, cwd }, store, policy) {
  const fileTools = { Write: "file_path", Edit: "file_path", MultiEdit: "file_path", NotebookEdit: "notebook_path" };
  if (fileTools[tool]) {
    const path = input[fileTools[tool]];
    if (!path) return null;
    const hit = store.findByPath(resolve(cwd || ".", path));
    if (!hit) return null;
    if (hit.where === "worktree" && !EDITABLE.includes(hit.run.state)) {
      return `run ${hit.run.id} is in state '${hit.run.state}'. Files can be edited only after the user approves the plan and before delivery`;
    }
    if (hit.where === "main" && EDITABLE.includes(hit.run.state)) {
      return `this is the user's own checkout. Edit the run worktree instead: ${hit.run.workspace.worktree}`;
    }
    return null;
  }
  if (tool === "Bash" || tool === "PowerShell") {
    const cmd = String(input.command || "");
    for (const run of store.list({ active: true })) {
      const ws = run.workspace;
      if (!ws) continue;
      const touches = [ws.worktree, ws.mainPath].some((p) => (cwd && resolve(cwd).startsWith(p)) || cmd.includes(p));
      if (!touches) continue;
      if (GIT_WRITE.test(cmd)) return "git changes for a run go through the factory tools (git_commit, git_push), not the shell";
      const inWorktree = (cwd && resolve(cwd).startsWith(ws.worktree)) || cmd.includes(ws.worktree);
      if (inWorktree && !EDITABLE.includes(run.state) && SHELL_WRITE.test(cmd)) {
        return `run ${run.id} is in state '${run.state}'. No file changes before plan approval or after review`;
      }
    }
    return null;
  }
  const name = tool.split("__").pop();
  if (tool.includes("_ado__") && name === "repo_pull_request_write" && input.action === "create") {
    const src = String(input.sourceRefName || "").replace(/^refs\/heads\//, "");
    const run = store.list({ active: true }).find((r) => r.workspace?.branch === src);
    if (!run || run.state !== "creating_pull_request") {
      return "a PR is created only for a run whose branch was pushed after review approval and delivery approval (state creating_pull_request)";
    }
    return null;
  }
  if (tool.includes("_factory__") && name === "run_approve") {
    const gate = input.gate === "delivery" ? "delivery" : "plan";
    if (policy.approvals?.[gate] === false) return null;
    let detail = "";
    try {
      const run = store.get(input.runId);
      detail = gate === "plan"
        ? `Work item #${run.workItemId}: ${run.plan?.summary || ""}\nChecks: ${(run.plan?.checks || []).map((c) => c.run).join(" | ")}`
        : `Work item #${run.workItemId}: push ${run.workspace?.branch} and open a draft PR. Review: ${run.review?.decision}.`;
    } catch { /* show generic text */ }
    return { ask: `APPROVAL NEEDED (${gate}). ${detail}\n${input.summary || ""}` };
  }
  return null;
}

function main() {
  let data;
  try {
    data = JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    process.exit(0);
  }
  const tool = data.tool_name || "";
  const input = data.tool_input || {};
  let reason = null;
  if (tool === "Bash" || tool === "PowerShell") reason = checkBash(String(input.command || ""));
  else if (tool === "Write") reason = checkContent(String(input.content || ""));
  else if (tool === "Edit") reason = checkContent(String(input.new_string || ""));
  else if (tool === "MultiEdit") reason = checkContent((input.edits || []).map((e) => e.new_string || "").join("\n"));
  else if (tool.startsWith("mcp__")) reason = checkAdo(tool, input);
  if (reason) block(reason);

  const settings = loadSettings();
  const gate = checkGates({ tool, input, cwd: data.cwd }, new RunStore(settings.dataDir), settings.config);
  if (gate && typeof gate === "object") {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: gate.ask } }));
    process.exit(0);
  }
  if (gate) block(gate);
  process.exit(0);
}

if (process.argv[1]?.endsWith("guard.mjs")) main();
