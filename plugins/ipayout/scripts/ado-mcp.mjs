#!/usr/bin/env node
// Launches Microsoft's Azure DevOps MCP server for the team org/project in config.json.
// Sign-in: "browser" (default, Microsoft sign-in window), "azcli", or "pat" (raw token is
// converted to the base64 "email:pat" form the server expects).
import { spawn } from "node:child_process";
import { loadSettings } from "./settings.mjs";

const ADO_MCP_VERSION = "2.11.1";
const DOMAINS = ["core", "work", "work-items", "repositories"];

const s = loadSettings();
const authMap = { browser: "interactive", interactive: "interactive", azcli: "azcli", pat: "pat" };
const auth = authMap[s.auth.toLowerCase()] || "interactive";

const env = { ...process.env, ado_mcp_project: s.project };
delete env.IPAYOUT_ADO_PAT;
if (auth === "pat") {
  if (!s.pat) {
    process.stderr.write("ipayout: sign-in method is 'pat' but no Personal Access Token is set (Plugins > ipayout > Configure).\n");
    process.exit(1);
  }
  env.PERSONAL_ACCESS_TOKEN = Buffer.from(`${s.email || "user"}:${s.pat}`).toString("base64");
}

const isWin = process.platform === "win32";
const child = spawn(
  isWin ? "npx.cmd" : "npx",
  ["-y", `@azure-devops/mcp@${ADO_MCP_VERSION}`, s.org, "--authentication", auth, "-d", ...DOMAINS],
  { stdio: "inherit", env, shell: isWin }
);

for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code, signal) => process.exit(signal ? 1 : code ?? 0));
child.on("error", (err) => {
  process.stderr.write(`ipayout: could not start npx (${err.message}). Install Node.js 20+ from https://nodejs.org\n`);
  process.exit(1);
});
