# Install guide — i-payout Ticket-to-PR (Claude Desktop)

Time: about 10 minutes per person. You do not need to use a terminal.

---

## Part A — Admin, once for the whole team (15 min)

1. **Put this repository in Azure Repos** in your project (for example
   `https://dev.azure.com/<org>/<project>/_git/i-payout-mini-code-factory`).
2. **Set the team values** in `plugins/ipayout/config.json` and commit:
   ```json
   { "ado_org": "<org>", "ado_project": "<project>", "in_progress_state": "Doing" }
   ```
   `in_progress_state`: Basic process → `Doing`, Agile/CMMI → `Active`, Scrum → `Committed`.
3. **Ticket rule for authors**: every ticket gets the tag `repo:<exact repository name>`.
4. *(Optional, Team/Enterprise plan — zero install for users)*: in claude.ai → Admin settings → Claude Code
   → Managed settings, add:
   ```json
   {
     "extraKnownMarketplaces": {
       "ipayout-tools": {
         "source": { "source": "git", "url": "https://dev.azure.com/<org>/<project>/_git/i-payout-mini-code-factory", "ref": "main" },
         "autoUpdate": true
       }
     },
     "enabledPlugins": { "ipayout@ipayout-tools": true }
   }
   ```
   Then users skip Part B step 3 — the plugin appears by itself at the next start.

---

## Part B — Each developer (10 min)

### 1. Install two free tools
| Tool | Windows | macOS |
|---|---|---|
| **Git** | https://git-scm.com/download/win (keep all defaults — includes Git Credential Manager) | https://git-scm.com/download/mac, then `brew install --cask git-credential-manager` |
| **Node.js 20+** (LTS) | https://nodejs.org → LTS installer | https://nodejs.org → LTS installer |

Restart Claude Desktop after installing.

### 2. Make a workspace folder
Create one folder for all your work, for example `Documents/ipayout-work`. In Claude Desktop open the
**Code** tab → **Select folder** → choose that folder. Claude clones the repositories it needs into it.

### 3. Add the plugin
In the Code tab click **+** → **Plugins** → **Add marketplace** and paste:
```
https://dev.azure.com/<org>/<project>/_git/i-payout-mini-code-factory
```
Then **Browse plugins** → **ipayout** → **Install**.
(Typing works too: `/plugin marketplace add <url>` then `/plugin install ipayout@ipayout-tools`.)

A form asks for **one value: your Azure DevOps email**. Fill it in and save. Restart the session.

### 4. Sign in
Type `/ipayout:ado-check` and press Enter.

- **Option A — work/school account (most companies):** a Microsoft sign-in window opens in your browser.
  Sign in with your work email. Done.
- **Option B — Personal Access Token:** use this if the window says *"You can't sign in here with a personal
  account"* (organizations owned by an @gmail/@outlook account), or if your company blocks the sign-in app.
  1. Open `https://dev.azure.com/<org>/_usersSettings/tokens` → **New Token**.
  2. Scopes → **Custom defined**: *Work Items: Read & write*, *Code: Read & write*, *Project and Team:
     Read*, *Identity: Read* (under "Show all scopes"). Expiry: 90 days. **Create** and copy the token.
  3. In Claude: **+** → **Plugins** → **Manage** → **ipayout** → **Configure**:
     *Sign-in method* = `pat`, *Personal Access Token* = paste. Save, restart the session.
  4. Never paste the token into the chat.

### 5. Check
`/ipayout:ado-check` prints a table. Every row must be **PASS** (WARN is OK):

| Check | Result |
|---|---|
| Sign-in · Organization · Project · Identity · Board · Tickets · Repositories · Local git | PASS |

### 6. Git sign-in (first push only)
The first time Claude pushes a branch, Git asks you to sign in:
- With Git Credential Manager a browser window opens — sign in with the same account.
- With a token (Option B): username = your email, password = the token. macOS saves it in Keychain.

---

## Daily use
| You type | What happens |
|---|---|
| `/ipayout:board` | What needs attention: new tickets, tickets in progress, questions answered, draft PRs. |
| `/ipayout:ticket 4821` | Claim → check info (asks the author if needed) → code → test → review → draft PR. |
| `/ipayout:pr-fix 57` | After review comments on a draft PR: fix, test, push, reply on each comment. |
| `/ipayout:ado-check` | When something looks wrong. |

You always review and merge the PR yourself. Claude never merges.

---

## Troubleshooting
| Problem | Fix |
|---|---|
| "You can't sign in here with a personal account" | Use Option B (token). |
| `/ipayout:...` commands are missing | **+** → Plugins → Manage: is *ipayout* enabled? Restart the session. |
| "ado tools missing" / MCP not connected | Install Node.js 20+, restart Claude Desktop. |
| Project FAIL | Ask the admin to check `config.json`; your account must be a member of the project. |
| Identity FAIL "signed in as someone else" | Sign out of the other Microsoft account in the browser, restart Claude. |
| Push fails (401/403) | Git sign-in (step 6). With a token: the token needs *Code: Read & write*. |
| "Blocked by i-payout guard: …" | A safety rule stopped a risky action (force push, push to main, secrets, network). This is intended. |
| Token expired | Create a new one, update it in Configure. |
