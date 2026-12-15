#!/usr/bin/env node
// PostToolUse hook: appends every tool call made while a run is active to that run's audit log (redacted).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadSettings } from "./lib/settings.mjs";
import { RunStore, TERMINAL, redact } from "./lib/runs.mjs";

const cut = (v, n = 600) => { const s = typeof v === "string" ? v : JSON.stringify(v ?? ""); return s.length > n ? `${s.slice(0, n)}…` : s; };

try {
  const data = JSON.parse(readFileSync(0, "utf8") || "{}");
  const settings = loadSettings();
  const store = new RunStore(settings.dataDir);
  const sessions = join(settings.dataDir, "sessions");
  mkdirSync(sessions, { recursive: true });
  const sessionFile = join(sessions, `${String(data.session_id || "default").replace(/[^\w-]/g, "")}.json`);
  const tool = data.tool_name || "";
  const response = cut(data.tool_response, 4000);

  if (tool.endsWith("_factory__run_start")) {
    const m = response.match(/\\?"id\\?":\s*\\?"(wi[\w.-]+)\\?"/);
    if (m) writeFileSync(sessionFile, JSON.stringify({ runId: m[1] }));
  }
  const runMatch = JSON.stringify(data.tool_input || {}).match(/"runId":"(wi[\w.-]+)"/);
  const runId = runMatch?.[1] || (existsSync(sessionFile) ? JSON.parse(readFileSync(sessionFile, "utf8")).runId : null);
  if (runId) {
    let active = false;
    try { active = !TERMINAL.includes(store.get(runId).state) || tool.includes("_factory__"); } catch { /* deleted run */ }
    if (active) {
      store.audit(runId, {
        actor: data.agent_type ? `subagent:${data.agent_type}` : "claude",
        event: "tool_call", tool,
        input: redact(cut(data.tool_input)),
        result: redact(cut(data.tool_response, 300)),
      });
    }
  }
} catch { /* auditing must never break the session */ }
process.exit(0);
