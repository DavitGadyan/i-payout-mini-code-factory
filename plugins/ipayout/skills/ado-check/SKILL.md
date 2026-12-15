---
name: ado-check
description: Confirm the user is signed in to the right Azure DevOps organization, project and board, and that Claude can read tickets and repositories. Use after install, when switching accounts, or when an Azure DevOps step fails.
argument-hint: ""
---

# /ado-check — am I connected to the right board?

## Settings
- ORG, PROJECT, IN_PROGRESS: read `${CLAUDE_PLUGIN_ROOT}/config.json` (`ado_org`, `ado_project`,
  `in_progress_state`). The same values are in the "ipayout settings:" line of the session context.
- ME (current user email): `${user_config.user_email}` — if this shows as a `${...}` placeholder, use ME from
  the "ipayout settings:" line; if that is "(not set)", tell the user to open Plugins > ipayout > Configure,
  enter their Azure DevOps email, restart, and stop.

Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md` first and follow it. Azure DevOps tools come from the
plugin MCP server `ado` (names end in `wit_work_item`, `wit_query`, `repo_pull_request_write`, …). If those
tools are missing or fail with an authentication error, stop and tell the user to run `/ipayout:ado-check`.

Make **read-only** calls only. Run the checks in order. Continue after a failure when possible, so the user
sees every problem at once.

1. **Sign-in** — call `core_list_projects`. If it fails, record FAIL with the error. Hint: "A Microsoft
   sign-in window should open in your browser. Sign in with ME. Then run /ipayout:ado-check again."
   If the error or the user says "You can't sign in here with a personal account", the org belongs to a
   personal Microsoft account (@gmail/@outlook): browser sign-in cannot work. Hint: "Create a Personal
   Access Token (INSTALL.md → Option B) and set Sign-in method = pat in Plugins > ipayout > Configure."
   If it is a 401/403, hint: "This account has no access to ORG. Ask your Azure DevOps admin to add ME."
2. **Organization** — PASS if step 1 worked (the server is bound to ORG).
3. **Project** — PASS if PROJECT is in the list (exact name). Else FAIL and list the projects you can see.
4. **Identity** — call `core_get_identity_ids` with `searchFilter: ME`. PASS if it resolves; show the display
   name. Then run WIQL (`wit_query`, action `wiql`):
   `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND ([System.AssignedTo] = @Me OR [System.CreatedBy] = @Me) ORDER BY [System.ChangedDate] DESC`
   with `top: 1`. If it returns an item, read it (`wit_work_item` get) and confirm that the AssignedTo or
   CreatedBy identity matches ME. A mismatch means the browser signed in with a different account: FAIL
   with "You are signed in as <other>. Sign out of that account in the browser and restart Claude."
   No items → WARN "could not cross-check; OK for new users".
5. **Board** — `core_list_project_teams` for PROJECT, then `work` action `get_team_settings` for the default
   team. Show the team name. Read one work item type with `wit_work_item` action `get_type` (try `Issue`,
   then `User Story`, then `Product Backlog Item`) and list its states. PASS if IN_PROGRESS is one of the
   states; else FAIL "Set the plugin option 'State for a claimed ticket' to one of: …".
6. **Tickets** — WIQL: `SELECT [System.Id],[System.Title],[System.State],[System.Tags] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.State] <> 'Done' AND [System.State] <> 'Closed' AND [System.State] <> 'Removed' ORDER BY [System.ChangedDate] DESC`, `top: 50`.
   Count open tickets and how many have a `repo:` tag.
7. **Repositories** — `repo_repository` action `list` for PROJECT. List names. WARN for any `repo:<name>`
   tag from step 6 that matches no repository.
8. **Local git** — run `git --version` (FAIL → "Install Git from https://git-scm.com"). If the current folder
   is a git repo, show `git remote -v`. Run `git ls-remote https://dev.azure.com/ORG/<url-encoded PROJECT>/_git/<first repo> HEAD`
   with a 20 s timeout: PASS if it prints a hash; else WARN "git cannot sign in to Azure Repos yet — see
   INSTALL.md step 'Git sign-in'".

Finish with one table:

| Check | Result | Detail |
|---|---|---|

Then one line: **Ready** (no FAIL) or **Not ready — fix the FAIL rows above**, and when ready:
"Next: run `/ipayout:board`".
