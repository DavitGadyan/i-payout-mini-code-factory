---
name: admin
description: One-time admin setup for the board - add an "In Review" state between the in-progress state and Done (creates an inherited process when the project uses a system process like Basic), and check the reviewers and workspace settings. Needs a Project Collection Administrator sign-in.
---

# /ipayout:admin — board review state and team settings

Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md`. All tools are `factory` tools.

1. `status` → show ORG, PROJECT, `policy.review_notify`, `policy.allowed_repos`, `workspaceRoot`.
2. `work_item_get` on any ticket (or `board_query` top 1) → current states with categories. If a
   **Resolved**-category state exists → "Review state already present: <name>", skip to 4.
3. AskUserQuestion: "Add an 'In Review' state to <types> in <PROJECT>?" → Add (Recommended) / Not now.
   Add → `process_add_review_state` (Claude Code asks to confirm). Show its `steps`. If `nextStep` is set, show
   it as the one remaining click-path and offer to re-check afterwards.
4. Reviewers: list `policy.review_notify`. They are added to every PR and @mentioned on the PR and the ticket
   (draft PRs send no review emails, mentions do). To change them, edit `plugins/ipayout/config.json` →
   `review_notify` and republish the plugin.
