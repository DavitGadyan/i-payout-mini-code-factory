# Company setup — once per company (admin, ~20 minutes)

The ipayout plugin is a **blueprint**: it contains no organization, project, user, reviewer or credential.
Each company connects it to its own Azure DevOps with these steps. Users then sign in as themselves.

## How sign-in and access work
- Claude talks to Azure DevOps through **Microsoft's remote Azure DevOps MCP server**
  (`https://mcp.dev.azure.com/<organization>`). Each user signs in with their **own Microsoft work account**
  (Claude Code: `/mcp` → *plugin:ipayout:ado* → Authenticate). Claude keeps the token; the plugin never sees it.
- Azure DevOps enforces the user's own permissions on every call. The plugin adds a second layer: each session is
  limited to the **one project the user chose**, to the **repositories Azure DevOps listed for that user**, and
  to writes that belong to an **active, approved run** (no creating/deleting items, no vote/complete/merge).
- Company policy `signin.per_session: true` (default): when a Claude session ends, the plugin signs the user out
  of the Azure DevOps MCP and clears git's Azure DevOps credential. Shared or swapped laptops keep nothing; the next
  person signs in as themselves.
- Git (clone/push) uses **Git Credential Manager**, Microsoft's sign-in for git (included in Git for Windows; on
  Entra-joined Windows it signs in silently).

## 1. Organization must use Microsoft Entra ID
Organization settings → **Microsoft Entra** must show a connected directory (company orgs normally do). The remote
MCP server does not accept personal-account organizations or PATs.

## 2. Register the sign-in app (Microsoft Entra admin center)
1. **App registrations → New registration** — name `Claude Azure DevOps MCP`, accounts in *this organizational
   directory only*.
2. **Authentication → Add a platform → Mobile and desktop applications** → custom redirect URI
   `http://localhost:3118/callback`. Set **Allow public client flows = Yes**. (No secret.)
3. **API permissions → Add a permission → APIs my organization uses → "Azure DevOps MCP"**
   (`2a72489c-aab2-4b65-b93a-a91edccf33b8`) → *Delegated* → `wit.write`, `repos.write`
   (read is included). If "Azure DevOps MCP" is not listed, an admin runs once:
   `az ad sp create --id 2a72489c-aab2-4b65-b93a-a91edccf33b8`.
4. **Grant admin consent** for the directory.
5. Copy the **Application (client) ID**. It is not a secret.

If you use location-based Conditional Access, allow the MCP server's addresses listed on Microsoft's
"remote MCP server" page.

## 3. Publish the plugin to your users
1. Import this repository (or just `.claude-plugin/` + `plugins/ipayout/`) into a repository of your own, e.g.
   `ai-factory-plugin` in Azure Repos. Product repositories stay separate.
2. Users install it from Claude Desktop (Code tab → **+** → Plugins → Add marketplace → your repo URL) and enter
   two values when asked: **Azure DevOps organization** and **Company sign-in app ID** (step 2).
3. Optional (Team/Enterprise plan): install for everyone with managed settings:
   ```json
   {
     "extraKnownMarketplaces": { "ai-factory": { "source": { "source": "git", "url": "<your plugin repo URL>", "ref": "main" }, "autoUpdate": true } },
     "enabledPlugins": { "ipayout@ipayout-tools": true }
   }
   ```

## 4. Per product repository (by the team, normal PR)
`.ipayout.json` on the default branch:
```json
{ "checks": [ { "name": "tests", "run": "npm ci && npm test", "cwd": "." } ], "reviewers": ["lead@yourcompany.com"] }
```
`checks` are the only commands Claude may run besides those in a user-approved plan. `reviewers` are added to every
draft PR and @mentioned. Add a `CLAUDE.md` with the repo's rules (template: `plugins/ipayout/templates/CLAUDE.md.template`).

## 5. Board review state (recommended)
Organization settings → Process → your process → *Create inherited process* (if it is a system process) → each
ticket type → States → **New state "In Review"**, category **Resolved** → Process → Projects → switch the project.
The plugin moves tickets to the first *Resolved* state when the PR opens. `/ipayout:admin` walks through this.

## 6. Policy (optional)
`plugins/ipayout/config.json` holds only neutral policy: approvals, critic, review fix cycles, branch prefix,
check timeouts, change records, per-session sign-in. Change it in your plugin repo if needed.
