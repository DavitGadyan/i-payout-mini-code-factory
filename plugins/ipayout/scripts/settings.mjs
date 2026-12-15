// Effective plugin settings: team values from config.json + per-user plugin options.
// Plugin options that were never saved arrive as empty or as a literal "${user_config.x}" — treat both as unset.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const clean = (v) => {
  const s = (v ?? "").toString().trim();
  return s.startsWith("${") ? "" : s;
};

export function loadSettings(env = process.env) {
  const team = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8"));
  return {
    org: clean(env.IPAYOUT_ADO_ORG) || team.ado_org,
    project: clean(env.IPAYOUT_ADO_PROJECT) || team.ado_project,
    inProgressState: team.in_progress_state,
    workItemTypes: team.work_item_types,
    email: clean(env.IPAYOUT_USER_EMAIL) || clean(env.CLAUDE_PLUGIN_OPTION_USER_EMAIL),
    auth: clean(env.IPAYOUT_ADO_AUTH) || clean(env.CLAUDE_PLUGIN_OPTION_AUTH) || "browser",
    pat: clean(env.IPAYOUT_ADO_PAT) || clean(env.CLAUDE_PLUGIN_OPTION_PAT),
  };
}
