# Install guide — i-payout AI Software Factory (Claude Desktop)

Users type **no terminal commands**. Everything runs from Claude Desktop → **Code** tab.

---

## Admin — once for the company

### Step 0 — Organization must use Microsoft Entra ID (work accounts)
Open `https://dev.azure.com/<org>/_settings/organizationAad` (Organization settings → **Microsoft Entra**).
- Shows a connected directory → done, go to Step 1.
- Shows **Connect directory** (organization owned by a personal @gmail/@outlook account):
  1. Sign in to https://portal.azure.com with the owner account. **Microsoft Entra ID** → note the
     directory (every Azure sign-up has a free "Default Directory").
  2. **Users → New user → Create new user** for each developer (e.g. `ai@<tenant>.onmicrosoft.com`).
     Optional: **Custom domain names → Add** your domain (e.g. `davidgadyan.com`), add the TXT record at your
     DNS provider, **Verify**, then use addresses like `ai@davidgadyan.com`.
  3. Back in Azure DevOps → Microsoft Entra → **Connect directory** → pick that directory → **Connect**.
     Boards, repos and history are kept. The owner signs out and in again.
  4. **Organization settings → Users → Add users**: the new accounts, Access level **Basic** (first 5 free),
     project → Contributors.
  Each new user signs in once at `https://dev.azure.com/<org>` in a private window to set a password.
  5. **After connecting, everyone is signed out.** When the owner signs in again and sees *"Name your Azure
     DevOps organization"*, do **not** click Continue — click **Switch directory** → the connected directory
     (or open `https://aex.dev.azure.com/me` and switch directory). The organization is there.

### Step 1 — Publish the plugin
1. Import this repository into Azure Repos (Repos → Import repository).
2. Edit `plugins/ipayout/config.json`: `ado_org`, `ado_project` (everything else can stay `auto`). Commit.
3. Each repository that tickets can target gets a `.ipayout.json` on its default branch listing the allowed
   checks (see this repo's `.ipayout.json`) and a `CLAUDE.md` (template:
   `plugins/ipayout/templates/CLAUDE.md.template`).
4. Ticket authors tag tickets `repo:<repository name>`.

### Step 1b — Board review state and reviewers
- Run **`/ipayout:admin`** once (as an organization admin): it adds an **In Review** state between the
  in-progress state and Done (creating an inherited process if the project uses Basic/Agile/Scrum). If it says
  one click remains (switch the project to the new process), do that click.
- `config.json` → `review_notify`: emails added as reviewers to every PR and @mentioned on the PR and the ticket.
- Publish the plugin from its **own repository** (e.g. `ipayout-plugin`). Product repositories hold only
  product code; Claude clones them into the workspace folder.

### Step 2 (optional, Team/Enterprise plan) — install for everyone automatically
claude.ai → Admin settings → Claude Code → Managed settings:
```json
{
  "extraKnownMarketplaces": {
    "ipayout-tools": { "source": { "source": "git", "url": "https://dev.azure.com/<org>/<project>/_git/<this repo>", "ref": "main" }, "autoUpdate": true }
  },
  "enabledPlugins": { "ipayout@ipayout-tools": true }
}
```

---

## Developer — 5 minutes

1. **Install** Git (git-scm.com, defaults) and **Node.js LTS** (nodejs.org). Restart Claude Desktop.
   Nothing else: no git credential setup, no tokens.
2. **Open a workspace folder** in the Code tab (e.g. `Documents/ipayout-work`). Claude clones repositories
   into it and works in isolated sub-folders, so your own changes are never touched.
3. **Add the plugin** (skip if your admin did Step 2): **+** → Plugins → Add marketplace → paste the
   repository URL → install **ipayout**. Enter **your work email** when asked. Restart the session.
4. Type **`/ipayout:setup`**. **Sign in once**: Claude shows a short code (already in your clipboard) and opens
   Microsoft's page — paste the code, choose your work account. No localhost page; the sign-in is kept in your
   OS keychain, so you will not be asked again on this computer. Setup then shows exactly what you can access
   (projects, ticket write, per-repo branch/PR rights). All rows PASS → ready.

### Daily use
| Type | What happens |
|---|---|
| `/ipayout:board` | Eligible tickets, work in progress, answered questions, draft PRs, unfinished runs. |
| `/ipayout:ticket` or *"implement the next ticket"* | Pick ticket → plan (**you approve**) → code + tests → independent review → (**you approve**) → draft PR linked to the ticket. |
| `/ipayout:pr-fix 57` | Act on PR review comments. |
| `/ipayout:runs` | Run audit trail, resume or cancel. |
| `/ipayout:history` | All change requests by requester (CSV/Markdown export). |

Claude never merges. You review and merge the PR in Azure Repos.

### Troubleshooting
| Message | Fix |
|---|---|
| "You can't sign in here with a personal account" | The organization is not on Entra ID yet — admin Step 0. |
| Not authorized / project missing | Admin adds you to the organization and project. |
| Push fails: not authorized | You need Contribute + Create branch on the repo — `/ipayout:setup` shows what is missing. |
| "Blocked by i-payout guard" / "cannot go from … to …" / "critic BLOCKED" | A safety gate stopped an unapproved or risky action. Intended. |
| Signed in with the wrong account | Ask Claude to `sign_out`, then run `/ipayout:setup` again. |
| ipayout commands missing | **+** → Plugins → Manage → enable ipayout; check Node.js is installed. |

### Fallback sign-ins (no Entra)
Plugins → ipayout → Configure → *Sign-in method*:
- `azcli` — reuses an `az login` session.
- `pat` — Personal Access Token (Work Items R/W, Code R/W, Project & Team Read, Identity Read) pasted into
  the masked field; stored in the OS keychain, never in files.
