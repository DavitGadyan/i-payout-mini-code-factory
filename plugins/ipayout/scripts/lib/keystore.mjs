// Secrets in the operating system's credential store (never in plugin files or the repo).
//   macOS: Keychain (`security`) · Windows: DPAPI-encrypted file (current user only) · Linux: `secret-tool`
//   anything else, or IPAYOUT_KEYSTORE=memory: process memory only.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const SERVICE = "ipayout-azure-devops";
const memory = new Map();

const run = (cmd, args, input) => {
  const r = spawnSync(cmd, args, { input, encoding: "utf8", timeout: 20_000 });
  return { ok: r.status === 0, out: (r.stdout || "").trim() };
};

function backend() {
  if (process.env.IPAYOUT_KEYSTORE === "memory") return "memory";
  if (process.platform === "darwin") return "keychain";
  if (process.platform === "win32") return "dpapi";
  return run("which", ["secret-tool"]).ok ? "secret-tool" : "memory";
}

const dpapiFile = (account) => join(process.env.LOCALAPPDATA || homedir(), "ipayout", `${account.replace(/[^\w.-]/g, "_")}.bin`);
const PS = (script) => ["-NoProfile", "-NonInteractive", "-Command", `Add-Type -AssemblyName System.Security; ${script}`];

export function keystoreName() {
  return { keychain: "macOS Keychain", dpapi: "Windows DPAPI (current user)", "secret-tool": "Linux Secret Service", memory: "memory only" }[backend()];
}

export function getSecret(account) {
  const b = backend();
  if (b === "keychain") { const r = run("security", ["find-generic-password", "-s", SERVICE, "-a", account, "-w"]); return r.ok ? r.out : null; }
  if (b === "secret-tool") { const r = run("secret-tool", ["lookup", "service", SERVICE, "account", account]); return r.ok && r.out ? r.out : null; }
  if (b === "dpapi") {
    const f = dpapiFile(account);
    if (!existsSync(f)) return null;
    const r = run("powershell", PS("$b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))"), readFileSync(f, "utf8"));
    return r.ok ? r.out : null;
  }
  return memory.get(account) ?? null;
}

export function setSecret(account, secret) {
  const b = backend();
  if (b === "keychain") return run("security", ["add-generic-password", "-U", "-s", SERVICE, "-a", account, "-w", secret]).ok;
  if (b === "secret-tool") return run("secret-tool", ["store", "--label", "ipayout Azure DevOps sign-in", "service", SERVICE, "account", account], secret).ok;
  if (b === "dpapi") {
    const r = run("powershell", PS("$s=[Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($s,$null,'CurrentUser'))"), secret);
    if (!r.ok) return false;
    mkdirSync(join(dpapiFile(account), ".."), { recursive: true });
    writeFileSync(dpapiFile(account), r.out, { mode: 0o600 });
    return true;
  }
  memory.set(account, secret);
  return true;
}

export function deleteSecret(account) {
  const b = backend();
  if (b === "keychain") run("security", ["delete-generic-password", "-s", SERVICE, "-a", account]);
  else if (b === "secret-tool") run("secret-tool", ["clear", "service", SERVICE, "account", account]);
  else if (b === "dpapi") rmSync(dpapiFile(account), { force: true });
  memory.delete(account);
}
