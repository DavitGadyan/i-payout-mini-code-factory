// End-to-end test of the factory workflow against a local bare repo standing in for Azure Repos.
// Covers spec acceptance tests AT-05, AT-06, AT-07, AT-08, AT-09, AT-10, AT-11, AT-12 (push part), AT-14, AT-15.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "ipayout-test-"));
const sh = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
Object.assign(process.env, {
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t",
  IPAYOUT_DATA_DIR: join(tmp, "data"), IPAYOUT_WORKSPACE: join(tmp, "ws"), IPAYOUT_KEYSTORE: "memory", IPAYOUT_USER_EMAIL: "dev@example.com", IPAYOUT_AUTH: "browser",
});

// "Azure Repos": bare repo with main containing .ipayout.json and one source file
const remote = join(tmp, "remote.git");
const seed = join(tmp, "seed");
sh(["init", "-q", "--bare", "-b", "main", remote], tmp);
sh(["init", "-q", "-b", "main", seed], tmp);
writeFileSync(join(seed, "app.txt"), "v1\n");
writeFileSync(join(seed, ".ipayout.json"), JSON.stringify({ checks: [{ name: "has-v2", run: "grep -q v2 app.txt" }] }));
sh(["add", "-A"], seed); sh(["commit", "-qm", "init"], seed); sh(["remote", "add", "origin", remote], seed); sh(["push", "-q", "origin", "main"], seed);

// the user's own checkout with uncommitted work (AT-06)
execFileSync("mkdir", ["-p", join(tmp, "ws")]);
sh(["clone", "-q", remote, join(tmp, "ws", "demo")], tmp);
writeFileSync(join(tmp, "ws", "demo", "app.txt"), "user's unsaved work\n");

const { TOOLS } = await import("../scripts/factory-mcp.mjs");
const { checkGates } = await import("../scripts/guard.mjs");
const { RunStore } = await import("../scripts/lib/runs.mjs");
const { loadConfig } = await import("../scripts/lib/settings.mjs");
const store = new RunStore(join(tmp, "data"));
const policy = loadConfig();
const call = (name, args) => TOOLS[name].run(args);
const acall = async (name, args) => TOOLS[name].run(args);
const gate = (tool, input, cwd) => checkGates({ tool, input, cwd }, store, policy);
const PLAN = { summary: "bump to v2", acceptanceCriteria: ["app shows v2"], clarifications: [{ question: "Which version?", answer: "v2", by: "dev@example.com" }], changes: ["app.txt"], checks: [] };
const REPO = { repo: "demo", remoteUrl: remote, defaultBranch: "refs/heads/main" };

test("full run: plan gate -> worktree -> checks -> review loop -> delivery gate -> push -> PR -> done", async () => {
  const { run } = call("run_start", { workItemId: 42, title: "Bump app to v2", requestedBy: { name: "Ann PM", email: "ann@example.com" }, requestedAt: "2026-12-14T10:00:00Z", url: "https://dev.azure.com/o/p/_workitems/edit/42" });
  const id = run.id;
  assert.equal(run.state, "analyzing_requirements");
  assert.equal(call("run_start", { workItemId: 42, title: "x", requestedBy: {} }).resumed, true, "no duplicate run");

  await assert.rejects(acall("run_update", { runId: id, to: "implementing" }), /cannot go/);
  await acall("run_update", { runId: id, to: "discovering_repository" });
  await acall("run_update", { runId: id, repo: { name: "demo" }, to: "planning" });
  await acall("run_update", { runId: id, plan: PLAN, to: "awaiting_plan_approval" });

  // AT-05: no workspace before plan approval; approval dialog is forced
  await assert.rejects(acall("workspace_prepare", { runId: id, ...REPO }), /after plan approval/);
  assert.ok(gate("mcp__plugin_ipayout_factory__run_approve", { runId: id, gate: "plan", summary: "ok" }).ask);
  assert.throws(() => call("run_approve", { runId: id, gate: "plan", summary: "x" }), /critic has not reviewed/);
  call("critique_record", { runId: id, stage: "plan", verdict: "block", summary: "wrong folder", points: [{ severity: "block", point: "x" }] });
  assert.throws(() => call("run_approve", { runId: id, gate: "plan", summary: "x" }), /BLOCKED/);
  call("critique_record", { runId: id, stage: "plan", verdict: "pass", summary: "fine" });
  call("run_approve", { runId: id, gate: "plan", summary: "user said yes" });

  const ws = await acall("workspace_prepare", { runId: id, ...REPO });
  assert.equal(ws.state, "implementing");
  assert.ok(existsSync(ws.worktree));
  // AT-06: user's uncommitted change untouched
  assert.equal(readFileSync(join(tmp, "ws", "demo", "app.txt"), "utf8"), "user's unsaved work\n");
  assert.ok(gate("Edit", { file_path: join(ws.mainPath, "app.txt") }), "editing the user's checkout is blocked");
  assert.equal(gate("Edit", { file_path: join(ws.worktree, "app.txt") }), null, "editing the worktree is allowed");
  assert.ok(gate("Bash", { command: "git commit -am x" }, ws.worktree), "shell git commit blocked");

  // AT-07: checks fail first (real exit code), then pass
  let r = call("run_checks", { runId: id });
  assert.equal(r.allPassed, false);
  assert.equal(r.state, "implementing");
  writeFileSync(join(ws.worktree, "app.txt"), "v2\n");
  r = call("run_checks", { runId: id });
  assert.equal(r.allPassed, true);
  assert.equal(r.state, "reviewing");

  // AT-08/09: reviewer sees the real diff, requests changes, then approves
  assert.match(call("git_diff", { runId: id }).diff, /\+v2/);
  assert.equal(call("review_record", { runId: id, decision: "changes_requested", summary: "add newline doc", findings: [{ severity: "minor" }] }).state, "changes_requested");
  writeFileSync(join(ws.worktree, "NOTES.md"), "v2 notes\n");
  assert.throws(() => call("review_record", { runId: id, decision: "approved", summary: "x" }), /reviewing/);
  call("run_checks", { runId: id });
  assert.equal(call("review_record", { runId: id, decision: "approved", summary: "looks good" }).state, "awaiting_delivery_approval");
  assert.ok(gate("Write", { file_path: join(ws.worktree, "late.txt"), content: "x" }), "no edits after review");

  // AT-11: no push without delivery approval
  call("git_commit", { runId: id, message: "#42 Bump app to v2" });
  await assert.rejects(acall("git_push", { runId: id }), /not approved delivery/);
  assert.throws(() => call("run_approve", { runId: id, gate: "delivery", summary: "ship it" }), /critic has not reviewed/);
  call("critique_record", { runId: id, stage: "delivery", verdict: "concerns", summary: "minor", points: [{ severity: "minor", point: "y" }] });
  call("run_approve", { runId: id, gate: "delivery", summary: "ship it" });
  const p = await acall("git_push", { runId: id });
  assert.equal(p.pushed, true);
  assert.equal(sh(["rev-parse", ws.branch], remote), p.sha, "remote really has the commit");
  assert.match(sh(["log", "-1", "--format=%B", ws.branch], remote), /AB#42/);
  // change-request ledger committed with the PR, grouped by requester
  const ledgerFile = sh(["ls-tree", "-r", "--name-only", ws.branch, "changes/"], remote);
  assert.match(ledgerFile, /^changes\/ann\/\d{4}-\d{2}-\d{2}-wi42\.md$/);
  assert.equal(ledgerFile.slice(12, 22), new Date().toISOString().slice(0, 10), "file is dated on delivery");
  const ledgerText = sh(["show", `${ws.branch}:${ledgerFile}`], remote);
  assert.match(ledgerText, /Requested by \| Ann PM <ann@example.com>/);
  assert.match(ledgerText, /Review \| approved after 1 fix cycle/);
  assert.match(ledgerText, /Which version\? → \*\*v2\*\*/);
  const listed = call("ledger_list", { requester: "ann" });
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0].filesChanged.sort(), ["NOTES.md", "app.txt"]);

  await assert.rejects(acall("run_update", { runId: id, to: "updating_work_item" }), /set pr first/);
  await acall("run_update", { runId: id, pr: { id: 7, url: "https://dev.azure.com/o/p/_git/demo/pullrequest/7" }, to: "updating_work_item" });
  await assert.rejects(acall("run_update", { runId: id, to: "completed" }), /work item update/);
  await acall("run_update", { runId: id, workItemUpdate: { action: "state->Doing + tag in-review", ok: false, detail: "403" }, to: "completed" });

  // AT-14: report is truthful about the failed ticket update
  const rep = call("run_get", { runId: id, audit: true });
  assert.match(rep.report, /COMPLETED/);
  assert.match(rep.report, /Plan critique: pass/);
  assert.match(rep.report, /Delivery critique: concerns/);
  assert.match(rep.report, /FAILED: 403/);
  assert.ok(rep.audit.some((e) => e.event === "push" && e.ok));
  assert.equal(readFileSync(join(tmp, "ws", "demo", "app.txt"), "utf8"), "user's unsaved work\n");
});

test("AT-10: review limit reached -> blocked, no delivery", async () => {
  const { run } = call("run_start", { workItemId: 43, title: "Limit test", requestedBy: { name: "Bob", email: "bob@example.com" } });
  const id = run.id;
  await acall("run_update", { runId: id, to: "discovering_repository" });
  await acall("run_update", { runId: id, repo: { name: "demo" }, to: "planning" });
  await acall("run_update", { runId: id, plan: { ...PLAN, checks: [{ name: "always", run: "true" }] }, to: "awaiting_plan_approval" });
  call("critique_record", { runId: id, stage: "plan", verdict: "pass", summary: "ok" });
  call("run_approve", { runId: id, gate: "plan", summary: "ok" });
  await acall("workspace_prepare", { runId: id, ...REPO });
  for (let i = 1; i <= 3; i++) {
    call("run_checks", { runId: id, names: ["always"] });
    const out = call("review_record", { runId: id, decision: "changes_requested", summary: `round ${i}` });
    assert.equal(out.state, i <= 2 ? "changes_requested" : "blocked");
  }
  assert.throws(() => call("run_approve", { runId: id, gate: "delivery", summary: "x" }), /approved review/);
  await assert.rejects(acall("git_push", { runId: id }), /awaiting_delivery_approval/);
});

test("AT-15: runs survive restart and can be listed and cancelled", async () => {
  const fresh = new RunStore(join(tmp, "data"));
  const active = fresh.list({ active: true });
  assert.ok(active.some((r) => r.workItemId === 43));
  const id = active.find((r) => r.workItemId === 43).id;
  assert.equal(call("run_cancel", { runId: id }).state, "cancelled");
  await assert.rejects(acall("run_update", { runId: id, to: "planning" }), /cancelled/);
});
