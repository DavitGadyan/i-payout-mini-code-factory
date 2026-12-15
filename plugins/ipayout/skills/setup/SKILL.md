---
name: setup
description: Check that the ipayout plugin is ready - prerequisites, Azure DevOps sign-in, organization, project, board states and repositories - and explain how to fix anything missing. Use on first use, after changing accounts, or when an Azure DevOps step fails.
---

# /ipayout:setup — is everything ready?

Read-only. Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md`. Run every check, then show one table
`| Check | Result | How to fix |` with PASS / WARN / FAIL, and end with **Ready** or **Not ready**.

1. **Plugin** — `factory` `status`. FAIL if the tool is missing ("Install Node.js 20+ from nodejs.org,
   restart Claude"). Show ORG, PROJECT, ME, sign-in method. ME empty → FAIL "Plugins → ipayout → Configure →
   enter your Azure DevOps email".
2. **Git** — from `status.prerequisites`: git missing → FAIL (git-scm.com). Sign-in method `browser` and no
   Git Credential Manager → WARN "Windows: included in Git for Windows. macOS: install Git Credential
   Manager from github.com/git-ecosystem/git-credential-manager/releases".
3. **Sign-in** — `ado` `core_list_projects`. A browser window may open: tell the user to sign in with ME.
   Errors:
   - "You can't sign in here with a personal account" → FAIL: "This organization is owned by a personal
     Microsoft account. Ask the admin to connect it to Microsoft Entra ID (INSTALL.md → Admin step 0), or set
     Sign-in method = pat."
   - 401/403/"not authorized" → FAIL: "Your account has no access to ORG. Ask the admin to add ME."
4. **Project** — PASS if PROJECT is listed (exact). Else FAIL and list the visible projects.
5. **Identity** — `core_get_identity_ids` with `searchFilter: ME` → PASS with the display name.
6. **Board** — `core_list_project_teams`, then `wit_work_item` `get_type` for the first type in
   `policy.eligible.work_item_types` that exists. Show its states with categories and the mapped
   active/review states (CONVENTIONS).
7. **Repositories** — `repo_repository` `list`. Show names; WARN if none.
8. **Runs** — `status.activeRuns`: if any, WARN "unfinished runs — /ipayout:runs".

When Ready: "Next: `/ipayout:board` or just say *implement the next ticket*."
