---
name: board
description: Show what needs attention on the Azure Boards board - eligible tickets, tickets in progress, tickets waiting for the author with new replies, stale claims, open draft PRs and unfinished runs. Read-only.
argument-hint: "[repo name]"
---

# /ipayout:board — what needs attention

Read-only. Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md`. Call `factory` `status` for PROJECT and policy.
Optional repo filter: `$ARGUMENTS`.

1. `ado` `wit_query` action `wiql` (`top: 200`):
   `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.State] NOT IN ('Done','Closed','Removed') ORDER BY [Microsoft.VSTS.Common.Priority] ASC, [System.CreatedDate] ASC`
   then `wit_work_item` `get_batch` for Title, State, Tags, AssignedTo, CreatedBy, ChangedDate, WorkItemType.
2. Get each type's states once (`get_type`) to know categories.
3. Sections (apply the repo filter):
   - **Eligible** — type in `policy.eligible.work_item_types`, state category `policy.eligible.state_category`,
     unassigned, none of Claude's tags. Flag "⚠ no repo tag".
   - **In progress** — `claude-active`. Age > 24 h with no PR → "⚠ stale".
   - **Waiting for author** — `needs-info`; read comments (`list_comments`); a newer comment than Claude's
     question → "💬 replied — /ipayout:ticket <id>".
   - **In review** — `in-review`.
   - **Draft PRs** — `repo_pull_request` `list` (active), source branch starts with `refs/heads/ticket/`.
   - **Unfinished runs** — `factory` `run_list` `active: true`.
4. Compact tables, ids as links `https://dev.azure.com/ORG/<PROJECT url-encoded>/_workitems/edit/<id>`.
   End with: "Next: `/ipayout:ticket <oldest eligible id>`".
