#!/usr/bin/env bash
# ipayout — one-command installer for macOS / Linux.
#
#   ./install.sh                 install everything (prerequisites + plugin) and set the organization
#   ./install.sh --org myorg     same, with the Azure DevOps organization given here
#   ./install.sh --check         only report what is installed / missing
#   ./install.sh --uninstall     remove the plugin
#
# What it does:
#   1. Node.js LTS  (needed by Microsoft's Azure DevOps MCP server and the plugin's helpers)
#   2. Git          (used locally by the plugin)
#   3. Claude Code  (the `claude` command; Claude Desktop's Code tab uses the same plugins)
#   4. Installs the ipayout plugin from THIS folder (no repository access or git sign-in needed)
#   5. Sets the plugin option "Azure DevOps organization"
# It never asks for or stores passwords or tokens. Your Microsoft sign-in happens later, inside Claude.
set -euo pipefail

MARKET="ipayout-tools"
PLUGIN="ipayout"
DEST="$HOME/.ipayout/marketplace"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="install"
ORG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE="check" ;;
    --uninstall) MODE="uninstall" ;;
    --org) ORG="${2:-}"; shift ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
  shift
done

say()  { printf "\033[1m%s\033[0m\n" "$*"; }
ok()   { printf "  \033[32m✔\033[0m %s\n" "$*"; }
warn() { printf "  \033[33m!\033[0m %s\n" "$*"; }
fail() { printf "  \033[31m✘\033[0m %s\n" "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

# ---------- locate the plugin next to this script ----------
PLUGIN_SRC=""
for c in "$HERE/plugin" "$HERE/plugins/ipayout" "$HERE/ai-factory/plugin" "$HERE/../plugins/ipayout"; do
  if [ -f "$c/.claude-plugin/plugin.json" ]; then PLUGIN_SRC="$(cd "$c" && pwd)"; break; fi
done

# organization: --org, else install-config.json next to the script
if [ -z "$ORG" ] && [ -f "$HERE/install-config.json" ]; then
  ORG="$(sed -n 's/.*"ado_org"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$HERE/install-config.json" | head -1)"
fi

node_major() { node -v 2>/dev/null | sed 's/^v\([0-9]*\).*/\1/'; }

check() {
  say "Checking this computer"
  local missing=0
  if have node && [ "$(node_major)" -ge 20 ]; then ok "Node.js $(node -v)"; else fail "Node.js 20+ missing"; missing=1; fi
  if have npx; then ok "npx"; else fail "npx missing (comes with Node.js)"; missing=1; fi
  if have git; then ok "$(git --version)"; else fail "Git missing"; missing=1; fi
  if have claude; then ok "Claude Code $(claude --version 2>/dev/null | head -1)"; else fail "Claude Code (claude command) missing"; missing=1; fi
  if [ -n "$PLUGIN_SRC" ]; then ok "plugin found: $PLUGIN_SRC"; else fail "plugin folder not found next to this script"; missing=1; fi
  if have claude && claude plugin list 2>/dev/null | grep -q "$PLUGIN@$MARKET"; then ok "ipayout plugin installed"; else warn "ipayout plugin not installed yet"; fi
  [ -n "$ORG" ] && ok "organization: $ORG" || warn "organization not set (use --org <name> or install-config.json)"
  return $missing
}

install_node() {
  if have node && [ "$(node_major)" -ge 20 ]; then ok "Node.js $(node -v)"; return; fi
  say "Installing Node.js LTS"
  if [ "$(uname)" = "Darwin" ]; then
    if have brew; then brew install node@22 && brew link --overwrite --force node@22 || true
    else
      local pkg
      pkg="$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | grep -o 'node-v[0-9.]*\.pkg' | head -1)"
      curl -fsSL -o "/tmp/$pkg" "https://nodejs.org/dist/latest-v22.x/$pkg"
      echo "  macOS asks for your password to install Node.js:"
      sudo installer -pkg "/tmp/$pkg" -target / && rm -f "/tmp/$pkg"
    fi
  elif have apt-get; then curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
  elif have dnf; then sudo dnf install -y nodejs
  else fail "Install Node.js 20+ from https://nodejs.org and run this script again"; exit 1; fi
  hash -r; have node && ok "Node.js $(node -v)" || { fail "Node.js still missing — open a new terminal and run again"; exit 1; }
}

install_git() {
  if have git && git --version >/dev/null 2>&1; then ok "$(git --version)"; return; fi
  say "Installing Git"
  if [ "$(uname)" = "Darwin" ]; then
    xcode-select --install 2>/dev/null || true
    fail "A macOS window opened to install the developer tools (includes Git). Finish it, then run this script again."; exit 1
  elif have apt-get; then sudo apt-get install -y git
  elif have dnf; then sudo dnf install -y git
  else fail "Install Git from https://git-scm.com and run this script again"; exit 1; fi
  ok "$(git --version)"
}

install_claude() {
  if have claude; then ok "Claude Code $(claude --version 2>/dev/null | head -1)"; return; fi
  say "Installing Claude Code (the claude command)"
  curl -fsSL https://claude.ai/install.sh | bash
  export PATH="$HOME/.local/bin:$PATH"
  have claude && ok "Claude Code installed" || { fail "Claude Code not found on PATH — open a new terminal and run again"; exit 1; }
}

install_plugin() {
  [ -n "$PLUGIN_SRC" ] || { fail "plugin folder not found next to this script"; exit 1; }
  if [ -z "$ORG" ]; then
    printf "  Azure DevOps organization (the part after dev.azure.com/): "
    read -r ORG
  fi
  [ -n "$ORG" ] || { fail "organization is required"; exit 1; }

  say "Installing the ipayout plugin"
  # a self-contained copy, so the downloaded folder can be deleted afterwards
  rm -rf "$DEST" && mkdir -p "$DEST/.claude-plugin" "$DEST/plugins"
  cp -R "$PLUGIN_SRC" "$DEST/plugins/$PLUGIN"
  rm -rf "$DEST/plugins/$PLUGIN/tests"
  cat > "$DEST/.claude-plugin/marketplace.json" <<JSON
{ "name": "$MARKET", "owner": { "name": "ipayout" },
  "plugins": [ { "name": "$PLUGIN", "source": "./plugins/$PLUGIN", "description": "Azure Boards ticket to reviewed draft PR" } ] }
JSON
  claude plugin uninstall "$PLUGIN@$MARKET" >/dev/null 2>&1 || true
  claude plugin marketplace remove "$MARKET" >/dev/null 2>&1 || true
  claude plugin marketplace add "$DEST" >/dev/null && ok "marketplace added ($DEST)"
  claude plugin install "$PLUGIN@$MARKET" --scope user --config "ado_org=$ORG" >/dev/null && ok "plugin installed for your user"
  echo "{\"ado_org\":\"$ORG\"}" | claude plugin configure "$PLUGIN@$MARKET" --values-stdin >/dev/null && ok "organization set: $ORG"
}

uninstall() {
  say "Removing the ipayout plugin"
  claude plugin uninstall "$PLUGIN@$MARKET" --scope user >/dev/null 2>&1 && ok "plugin removed" || warn "plugin was not installed"
  claude plugin marketplace remove "$MARKET" >/dev/null 2>&1 && ok "marketplace removed" || true
  rm -rf "$DEST" && ok "files removed ($DEST)"
  echo "  Your run history in ~/.ipayout/runs was kept; delete that folder too if you want."
}

case "$MODE" in
  check) check || true ;;
  uninstall) uninstall ;;
  install)
    say "ipayout installer"
    install_node; install_git; install_claude; install_plugin
    echo
    say "Done. Next:"
    echo "  1. Open Claude Desktop → Code tab → Select folder → a work folder (e.g. Documents/ai-work)."
    echo "     (Restart Claude Desktop first if it was open.)"
    echo "  2. Type /ipayout:start → sign in with your work account in the browser → pick your project."
    echo "  3. Type /ipayout:board, then /ipayout:ticket (or: implement the next ticket)."
    ;;
esac
