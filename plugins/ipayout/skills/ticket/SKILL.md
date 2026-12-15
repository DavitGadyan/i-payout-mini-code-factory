---
name: ticket
description: Take one Azure Boards ticket to a reviewed draft pull request in Azure Repos - claim it, check it has enough information (ask the author if not), code, test, review against the i-payout policies, open a draft PR and write back to the ticket.
argument-hint: "<work item id>"
disable-model-invocation: true
---

# /ticket — ticket to draft PR

## Settings
- ORG, PROJECT, IN_PROGRESS: read `${CLAUDE_PLUGIN_ROOT}/config.json` (`ado_org`, `ado_project`,
  `in_progress_state`). The same values are in the "ipayout settings:" line of the session context.
- ME (current user email): `${user_config.user_email}` — if this shows as a `${...}` placeholder, use ME from
  the "ipayout settings:" line; if that is "(not set)", tell the user to open Plugins > ipayout > Configure,
  enter their Azure DevOps email, restart, and stop.

Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md` first and follow it. Azure DevOps tools come from the
plugin MCP server `ado`. If those tools are missing or fail with an authentication error, stop and tell the
user to run `/ipayout:ado-check`.

Ticket id: `$ARGUMENTS`. If it is empty or not a number, ask for it and stop.

Keep the user informed with one short line per phase ("1/9 Reading ticket…"). Write every outcome back to
the ticket — Azure Boards is the only shared state between developers.

## 1. Read
`wit_work_item` action `get`, `project: PROJECT`, `id`, `expand: "all"`. Note: `System.Rev`, Title,
Description, `Microsoft.VSTS.Common.AcceptanceCriteria` (or Repro Steps), State, Tags, AssignedTo,
CreatedBy (author). Read comments with action `list_comments`.
Stop if the work item is not in PROJECT, or its State is Done/Closed/Removed.

## 2. Claim (stop if someone else holds it)
- AssignedTo is set and is not ME → stop: "Ticket <id> is assigned to <name>. Pick another or ask them."
- Tags contain `claude-active` and AssignedTo is not ME → stop, same message.
- Tags contain `in-review` → stop: "Draft PR already exists — use /ipayout:pr-fix <pr id>."
- Otherwise `wit_work_item_write` action `update` with `updates`:
  `[{op:"test", path:"/rev", value:<Rev>}, {op:"add", path:"/fields/System.AssignedTo", value:ME},
  {op:"add", path:"/fields/System.State", value:IN_PROGRESS},
  {op:"add", path:"/fields/System.Tags", value:<tags + claude-active, minus needs-info>}]`.
  If the `test` op fails, someone changed the ticket at the same moment: re-read once and re-check; if it
  is now claimed by someone else, stop.
- Add the Claim comment (`wit_work_item_comment_write` action `add`, Markdown).

## 3. Route
Find `repo:<name>` in Tags. Check it with `repo_repository` action `get` (`repositoryNameOrId: <name>`).
Missing tag or unknown repo → go to **Needs info** with the question "Which repository should this change
go in? Add the tag `repo:<name>`." Get the default branch (`defaultBranch`, e.g. `refs/heads/main`).
Locate or clone the local folder (CONVENTIONS → Local folders). In that folder: `git fetch origin`,
`git status --porcelain` (must be clean — if not, stop and tell the user which files are uncommitted).

## 4. Readiness check
Read the repo's `CLAUDE.md` (and `README.md`) and look at the code the ticket refers to. Score the ticket
against the Definition of Ready. Only ask about things you cannot find out from the code or the ticket.
**Needs info** (not ready):
- Post the Needs-info comment: @mention the author (CreatedBy email), 1–5 numbered questions, each
  answerable in one line, specific to this code (name files/endpoints you found).
- Update tags: add `needs-info`, remove `claude-active`. Leave state and assignee unchanged.
- Tell the user what you asked and stop. Do not write code.

## 5. Overlap check
`repo_pull_request` action `list` (repository id, status active, `includeChangedFiles: true` if
available). If an open PR changes files you expect to touch, warn the user and add the PR ids to the PR
body later. Continue.

## 6. Plan and code
- `git checkout -b ticket/<id>-<slug> origin/<default branch>` (branch exists remotely → check it out).
- Write a short plan (files, tests) to the user. For a change > ~300 lines or > 10 files, show the plan
  and ask the user to confirm before coding.
- Implement following the repo's `CLAUDE.md`. Add or update tests for every behaviour change.
- Run the test command from `CLAUDE.md` (or the obvious one: `pytest`, `npm test`, `dotnet test`). Fix
  until green. If tests cannot run locally, say why and continue — the PR body must say "tests not run".

## 7. Review (max 3 rounds)
Launch the **reviewer** subagent of this plugin with: ticket id, title, acceptance criteria, repo path,
base `origin/<default branch>`, and the test result. It returns `PASS` or `FIX` with a list.
On `FIX`: fix, re-run tests, review again. After 3 rounds with `FIX`, continue but list the open items
in the PR body under "Reviewer — open items".

## 8. Draft PR
- Commit (`#<id> <summary>` + body with `AB#<id>`), then `git push -u origin ticket/<id>-<slug>`.
  If push fails with an auth error, stop and point the user to INSTALL.md "Git sign-in".
- `repo_pull_request_write` action `create`: `repositoryId`, `project: PROJECT`,
  `sourceRefName: refs/heads/ticket/<id>-<slug>`, `targetRefName: <default branch>`, `isDraft: true`,
  `title: "#<id> <ticket title>"`, `workItems: "<id>"`, `description`:
  ```
  ## Ticket
  AB#<id> — <title>
  ## What changed
  - …
  ## Tests
  <command> → <result>
  ## Reviewer
  <PASS/FIX> (<rounds> rounds) — <one line>
  ## Risk
  <low/medium/high> — <why>. <"payout-critical: needs 2 human approvals" if money/ledger/fee/settlement code changed>
  ## Overlapping PRs
  <none / list>
  ---
  🤖 Draft opened by Claude Code for <ME>. A human reviews and merges.
  ```

## 9. Write back
- Comment: the Draft-PR template with the PR link
  `https://dev.azure.com/ORG/<url-encoded PROJECT>/_git/<repo>/pullrequest/<pr id>`.
- Tags: add `in-review`, remove `claude-active`. Leave state unchanged.
- Tell the user: PR link, ticket link, test result, Reviewer verdict, and "Next: review the PR in Azure
  Repos; after comments run `/ipayout:pr-fix <pr id>`".

## If anything fails midway
Leave the ticket in a clear state: comment what happened, remove `claude-active` if you stop before a PR,
and tell the user the exact next step.
