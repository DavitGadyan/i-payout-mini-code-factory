---
name: setup
description: Check that the ipayout plugin is ready - sign-in (one Microsoft device code), organization, project, the user's ticket and repository permissions, board states and workspace folder - and explain how to fix anything missing. Use on first use, after changing accounts, or when an Azure DevOps step fails.
---

# /ipayout:setup — is everything ready?

Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md`. All tools are `factory` tools. Run every check, then one
table `| Check | Result | How to fix |` (PASS / WARN / FAIL) and **Ready** or **Not ready**.

1. **Plugin** — `status`. Missing tool → FAIL "Install Node.js LTS from nodejs.org, restart Claude". ME empty →
   FAIL "Plugins → ipayout → Configure → your Azure DevOps email". Git missing → FAIL (git-scm.com).
2. **Sign-in** — `sign_in`. `signedIn: true` → PASS (stored in the OS keychain). Otherwise show:
   "Paste code **<userCode>** (already copied) on the Microsoft page that opened (<uri>), choose ME." Then
   `sign_in wait: true` until signed in. Errors: "personal account" → FAIL "the organization must use Microsoft
   Entra ID (INSTALL.md admin step 0)".
3. **Access** — `access_check`: identity (FAIL if `emailMatches: false`: "signed in as X — `sign_out`, then sign
   in as ME"), project visible, work items read/write, table per repo
   `read | contribute | create branch | pull request | allowed | can deliver | empty`.
4. **Board** — `board_query` (top 50) → count open tickets, how many have `repo:` tags. `work_item_get` on one
   ticket → its states with categories: WARN when no **Resolved**-category state ("run /ipayout:admin to add In
   Review").
5. **Workspace** — `status.workspaceRoot`: target repos are cloned there, never into the plugin repo.
6. **Runs and history** — `run_list active: true`, `ledger_list` counts.

Ready → "Next: `/ipayout:board`, or say *implement the next ticket*."
