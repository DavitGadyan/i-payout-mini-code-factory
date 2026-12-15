---
name: board
description: Show what needs attention on the Azure Boards board - new unassigned tickets, tickets Claude is working on, needs-info tickets with new replies, stale claims and open draft PRs. Read-only.
argument-hint: "[repo name filter]"
---

# /board — what needs attention

## Settings
- ORG, PROJECT, IN_PROGRESS: read `${CLAUDE_PLUGIN_ROOT}/config.json` (`ado_org`, `ado_project`,
  `in_progress_state`). The same values are in the "ipayout settings:" line of the session context.
- ME (current user email): `${user_config.user_email}` — if this shows as a `${...}` placeholder, use ME from
  the "ipayout settings:" line; if that is "(not set)", tell the user to open Plugins > ipayout > Configure,
  enter their Azure DevOps email, restart, and stop.

Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md` first and follow it. Azure DevOps tools come from the
plugin MCP server `ado` (names end in `wit_work_item`, `wit_query`, `repo_pull_request_write`, …). If those
tools are missing or fail with an authentication error, stop and tell the user to run `/ipayout:ado-check`.

Read-only. Optional filter from the user: `$ARGUMENTS` (a repo name; empty = all).

1. WIQL (`wit_query` action `wiql`, `top: 200`):
   `SELECT [System.Id],[System.Title],[System.State],[System.Tags],[System.AssignedTo],[System.CreatedBy],[System.ChangedDate] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.State] NOT IN ('Done','Closed','Removed','Resolved') ORDER BY [System.ChangedDate] DESC`
   Fetch the fields with `wit_work_item` action `get_batch` if the query returns ids only.
2. Sort into sections (apply the repo filter on the `repo:` tag):
   - **New — ready to start**: unassigned, no `claude-active`/`needs-info`/`in-review`.
     Mark tickets with no `repo:` tag as "⚠ no repo tag".
   - **Claude working**: `claude-active`. Show assignee and age. Age > 24 h and no PR → "⚠ stale claim —
     release it by removing the tag and the assignee".
   - **Needs info**: `needs-info`. For each, read comments (`wit_work_item` action `list_comments`). If a
     comment by someone other than the Claude question's poster is newer than the last "🤖 **Claude Code**
     needs more information" comment → "💬 author replied — run /ipayout:ticket <id>".
   - **In review**: `in-review`.
3. Open draft PRs: `repo_pull_request` action `list` for PROJECT, status active. Keep PRs whose source
   branch starts with `refs/heads/ticket/`. Show PR id, repo, ticket id, draft flag, created by.
4. Output compact tables per section (ID · Title · Repo · Assignee · Age · Note). Ticket IDs as links
   `https://dev.azure.com/ORG/<url-encoded PROJECT>/_workitems/edit/<id>`.
   End with one suggestion: the oldest ready, unassigned ticket → "Next: `/ipayout:ticket <id>`".
