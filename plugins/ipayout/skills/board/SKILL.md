---
name: board
description: Show what needs attention on the Azure Boards board - eligible tickets, tickets in progress, tickets waiting for the author with new replies, tickets in review, open draft PRs and unfinished runs. Read-only.
argument-hint: "[repo name]"
---

# /ipayout:board — what needs attention

Read-only. Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md`. All tools are `factory` tools.
Optional repo filter: `$ARGUMENTS`.

1. `status`, then `board_query` (open items).
2. Sections (repo filter on the `repo:` tag):
   - **Eligible** — type in `policy.eligible.work_item_types`, Proposed-category state, unassigned, no Claude
     tags. Flag "⚠ no repo tag".
   - **In progress** — `claude-active`; > 24 h old → "⚠ stale".
   - **Waiting for author** — `needs-info`; `work_item_get` → a comment newer than Claude's question →
     "💬 replied — /ipayout:ticket <id>".
   - **In review** — `in-review` (with PR from `pr_list` if known).
   - **Unfinished runs** — `run_list active: true`.
3. Compact tables, ids linked `https://dev.azure.com/ORG/<PROJECT url-encoded>/_workitems/edit/<id>`.
   End with "Next: `/ipayout:ticket <oldest eligible id>`".
