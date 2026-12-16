# ipayout — one-command installer for Windows (PowerShell).
#
#   powershell -ExecutionPolicy Bypass -File .\install.ps1                install everything + set the organization
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Org myorg     same, organization given here
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Check         only report what is installed / missing
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall     remove the plugin
#
# Installs Node.js LTS and Git (with Git Credential Manager) via winget, the `claude` command if missing, then the
# ipayout plugin from THIS folder and the "Azure DevOps organization" option. No passwords or tokens are asked for
# or stored; the Microsoft sign-in happens later inside Claude.
param([string]$Org = "", [switch]$Check, [switch]$Uninstall)
$ErrorActionPreference = "Stop"

$Market = "ipayout-tools"; $Plugin = "ipayout"
$Dest = Join-Path $HOME ".ipayout\marketplace"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path

function Say($t) { Write-Host $t -ForegroundColor White }
function Ok($t) { Write-Host "  [ok] $t" -ForegroundColor Green }
function Warn($t) { Write-Host "  [!]  $t" -ForegroundColor Yellow }
function Fail($t) { Write-Host "  [x]  $t" -ForegroundColor Red }
function Have($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User") + ";$HOME\.local\bin" }

# plugin folder next to this script
$PluginSrc = @("$Here\plugin", "$Here\plugins\ipayout", "$Here\ai-factory\plugin", "$Here\..\plugins\ipayout") |
  Where-Object { Test-Path (Join-Path $_ ".claude-plugin\plugin.json") } | Select-Object -First 1
if ($PluginSrc) { $PluginSrc = (Resolve-Path $PluginSrc).Path }

# organization: -Org, else install-config.json next to the script
if (-not $Org -and (Test-Path "$Here\install-config.json")) {
  $Org = (Get-Content "$Here\install-config.json" -Raw | ConvertFrom-Json).ado_org
}

function NodeMajor { if (Have node) { [int]((node -v).TrimStart("v").Split(".")[0]) } else { 0 } }

function Do-Check {
  Say "Checking this computer"
  if ((NodeMajor) -ge 20) { Ok "Node.js $(node -v)" } else { Fail "Node.js 20+ missing" }
  if (Have git) { Ok "$(git --version)" } else { Fail "Git missing" }
  if (Have claude) { Ok "Claude Code $(claude --version)" } else { Fail "Claude Code (claude command) missing" }
  if ($PluginSrc) { Ok "plugin found: $PluginSrc" } else { Fail "plugin folder not found next to this script" }
  if ((Have claude) -and ((claude plugin list) -match "$Plugin@$Market")) { Ok "ipayout plugin installed" } else { Warn "ipayout plugin not installed yet" }
  if ($Org) { Ok "organization: $Org" } else { Warn "organization not set (use -Org <name> or install-config.json)" }
}

function Install-Winget($id, $name) {
  if (-not (Have winget)) { Fail "winget missing - install '$name' manually, then run again"; exit 1 }
  Say "Installing $name"
  winget install --id $id -e --silent --accept-package-agreements --accept-source-agreements | Out-Null
  Refresh-Path
}

if ($Check) { Do-Check; exit 0 }

if ($Uninstall) {
  Say "Removing the ipayout plugin"
  try { claude plugin uninstall "$Plugin@$Market" --scope user | Out-Null; Ok "plugin removed" } catch { Warn "plugin was not installed" }
  try { claude plugin marketplace remove $Market | Out-Null; Ok "marketplace removed" } catch {}
  if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest; Ok "files removed ($Dest)" }
  exit 0
}

Say "ipayout installer"
if ((NodeMajor) -lt 20) { Install-Winget "OpenJS.NodeJS.LTS" "Node.js LTS" }
if ((NodeMajor) -ge 20) { Ok "Node.js $(node -v)" } else { Fail "Node.js still missing - open a new PowerShell and run again"; exit 1 }
if (-not (Have git)) { Install-Winget "Git.Git" "Git for Windows (includes Git Credential Manager)" }
if (Have git) { Ok "$(git --version)" } else { Fail "Git still missing - open a new PowerShell and run again"; exit 1 }
if (-not (Have claude)) {
  Say "Installing Claude Code (the claude command)"
  Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
  Refresh-Path
}
if (Have claude) { Ok "Claude Code $(claude --version)" } else { Fail "Claude Code not found - open a new PowerShell and run again"; exit 1 }

if (-not $PluginSrc) { Fail "plugin folder not found next to this script"; exit 1 }
if (-not $Org) { $Org = Read-Host "  Azure DevOps organization (the part after dev.azure.com/)" }
if (-not $Org) { Fail "organization is required"; exit 1 }

Say "Installing the ipayout plugin"
if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest }
New-Item -ItemType Directory -Force -Path "$Dest\.claude-plugin", "$Dest\plugins" | Out-Null
Copy-Item -Recurse $PluginSrc "$Dest\plugins\$Plugin"
if (Test-Path "$Dest\plugins\$Plugin\tests") { Remove-Item -Recurse -Force "$Dest\plugins\$Plugin\tests" }
@"
{ "name": "$Market", "owner": { "name": "ipayout" },
  "plugins": [ { "name": "$Plugin", "source": "./plugins/$Plugin", "description": "Azure Boards ticket to reviewed draft PR" } ] }
"@ | Set-Content -Encoding UTF8 "$Dest\.claude-plugin\marketplace.json"

try { claude plugin uninstall "$Plugin@$Market" | Out-Null } catch {}
try { claude plugin marketplace remove $Market | Out-Null } catch {}
claude plugin marketplace add $Dest | Out-Null; Ok "marketplace added ($Dest)"
claude plugin install "$Plugin@$Market" --scope user --config "ado_org=$Org" | Out-Null; Ok "plugin installed for your user"
"{`"ado_org`":`"$Org`"}" | claude plugin configure "$Plugin@$Market" --values-stdin | Out-Null; Ok "organization set: $Org"

Write-Host ""
Say "Done. Next:"
Write-Host "  1. Open Claude Desktop -> Code tab -> Select folder -> a work folder (e.g. Documents\ai-work). Restart Claude Desktop first if it was open."
Write-Host "  2. Type /ipayout:start -> sign in with your work account in the browser -> pick your project."
Write-Host "  3. Type /ipayout:board, then /ipayout:ticket (or: implement the next ticket)."
