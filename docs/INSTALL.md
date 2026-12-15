# User guide — ipayout in Claude Desktop

Your admin has done the company setup (`docs/COMPANY_SETUP.md`) and gives you two values: the **Azure DevOps
organization** and the **company sign-in app ID**. You need no tokens and no passwords besides your own Microsoft
sign-in.

## Once per computer
1. Install **Git** (git-scm.com — on Windows keep the defaults, it includes Git Credential Manager; on macOS also
   install Git Credential Manager) and **Node.js LTS** (nodejs.org). Restart Claude Desktop.
2. Claude Desktop → **Code** tab → **Select folder** → a workspace folder (e.g. `Documents/ai-work`). Claude clones
   repositories into it and works in isolated sub-folders, never in your own changes.
3. If the plugin is not already installed by your admin: **+** → Plugins → Add marketplace → the URL your admin
   gave → install **ipayout** → enter the organization and the sign-in app ID.

## Every session
1. Type **`/ipayout:start`**.
2. If asked to sign in: type `/mcp` → **plugin:ipayout:ado** → **Authenticate** → sign in with your work account
   in the browser → back in Claude say *continue*. (This is Microsoft's sign-in; the plugin never sees it.)
3. Pick your **project** from the list — it shows only projects you can access. Confirm your work email.
4. Work: `/ipayout:board`, `/ipayout:ticket` (or *"implement the next ticket"*), `/ipayout:pr-fix`, `/ipayout:runs`,
   `/ipayout:history`.
5. When the session ends you are signed out automatically (company policy) — the next person on this computer
   signs in as themselves.

## What happens on a ticket
Claude reads the ticket → asks you about anything unclear (dialog) → plan → **critic** checks it → **you approve**
→ branch created and ticket moved to *in progress* in Azure DevOps (this also proves your permissions) → code in an
isolated folder → checks → independent **code review** → **critic** checks the result → **you approve** → push →
**draft PR** with reviewers @mentioned → ticket to *In Review*. Claude never merges.

## Troubleshooting
| Message | Fix |
|---|---|
| "choose the organization and project first" | Run `/ipayout:start`. |
| ado tools missing / "needs authentication" | `/mcp` → plugin:ipayout:ado → Authenticate. |
| Sign-in error about the app or consent | Ask your admin (COMPANY_SETUP step 2: consent, redirect URI, public client). |
| Your project is not in the list | You have no access — ask the project admin to add you. |
| "Branch … not created" / permission error from Azure DevOps | You lack Contribute / Create branch on that repo — ask the project admin. |
| Push fails | Git Credential Manager opens a Microsoft sign-in — use your work account. |
| "Blocked by i-payout guard" / "critic BLOCKED" / "limited to project" | A safety rule stopped an action. Intended. |
