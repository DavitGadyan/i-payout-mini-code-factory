#!/usr/bin/env node
// SessionEnd hook: forget this session's project context and, when the company policy says so (default), sign the
// user out of Azure DevOps (Claude's MCP sign-in and git's cached Azure DevOps credential). Shared or swapped
// laptops keep nothing — the next session signs in again as whoever uses it.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { loadSettings } from "./lib/settings.mjs";
import { clearSession } from "./lib/session.mjs";

export function sessionEnd(data, settings = loadSettings(), run = spawnSync) {
  const done = [];
  clearSession(settings.dataDir, data.session_id);
  done.push("session context cleared");
  if (settings.config.signin?.per_session !== false) {
    const claude = process.platform === "win32" ? "claude.cmd" : "claude";
    const r = run(claude, ["mcp", "logout", "plugin:ipayout:ado"], { encoding: "utf8", timeout: 15_000, shell: process.platform === "win32" });
    done.push(`Azure DevOps MCP sign-out: ${r.status === 0 ? "ok" : "skipped"}`);
    const g = run("git", ["credential", "reject"], { input: "protocol=https\nhost=dev.azure.com\n\n", encoding: "utf8", timeout: 15_000 });
    done.push(`git Azure DevOps credential: ${g.status === 0 ? "cleared" : "skipped"}`);
  }
  return done;
}

if (process.argv[1]?.endsWith("session-end.mjs")) {
  try { sessionEnd(JSON.parse(readFileSync(0, "utf8") || "{}")); } catch { /* never block exit */ }
  process.exit(0);
}
