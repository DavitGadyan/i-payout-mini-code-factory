---
name: ticket
description: Implement one Azure Boards work item end to end - pick or read the ticket, confirm the repository, propose a plan for approval, implement in an isolated worktree, run checks, get an independent review, and after approval push and open a draft PR linked to the ticket. Use for "/ipayout:ticket 123", "implement the next ticket", "work on ticket 123".
argument-hint: "[work item id]"
---

# /ipayout:ticket — one ticket to a reviewed draft PR

Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md` first. Call `factory` `status` (ORG, PROJECT, ME, policy).
Show a one-line stage marker as you go: `[2/8 Plan] …`. Report only what tools confirmed.

## 1. Ticket
- `$ARGUMENTS` has an id → use it. Otherwise list eligible tickets exactly like `/ipayout:board` "Eligible".
  One clear candidate → propose it; several → show the top 5 and **ask the user to pick** (never choose
  silently). None → say so and stop.
- `wit_work_item` `get` (`expand: all`) + `list_comments`. Stop if Done/Closed/Removed, if assigned to
  someone else, or tagged `claude-active` by someone else.
- `factory` `run_start` (workItemId, title, `requestedBy` = CreatedBy `{name, email}`, `requestedAt` =
  CreatedDate, `url` = ticket web link). The requester is recorded in the change ledger. `resumed: true` → tell the user and continue from its state
  (see `/ipayout:runs` resume rules).
- Show: ORG / PROJECT / #id / title / type / state / acceptance criteria (verbatim) / author.

## 2. Requirements → `run_update to: discovering_repository`
Check the Definition of Ready (CONVENTIONS). If anything is unclear, **ask the user right away with the
AskUserQuestion tool** (the question dialog in Claude) — do not just write questions as text:
- Up to 4 questions per dialog, each with 2–4 concrete options you derived from the code and the ticket
  (first option = your recommendation, marked "(Recommended)"). The user can always type another answer.
- Add one more question when useful: "Who should answer?" → "I'll answer now" / "Ask the ticket author".
- More than 4 open points → ask the most important 4 first, then a second dialog.
Then:
- **User answered** → each answer becomes an acceptance criterion (never invent others). Keep them as
  `clarifications [{question, answer, by: ME}]` for the plan. Post the Clarified comment on the ticket
  (CONVENTIONS) so the author sees what was decided, and continue.
- **User chose "Ask the ticket author"** (or there is no interactive user) → add the Questions comment,
  tag `needs-info`, `run_update to: blocked, reason: "needs info"`, stop.

## 3. Repository → `run_update repo:{name,id,remoteUrl,defaultBranch} to: planning`
From the `repo:` tag → `repo_repository` `get`. Then `factory` `access_check`: the repo must show
`canDeliver: true` (read, contribute, create branch, pull request, allowed by policy) and work items `write`;
otherwise tell the user exactly which permission is missing, `run_update to: blocked`, stop. No tag or not found → `repo_repository` `list`, ask the user
to pick, offer to add the tag. Read the repo's `CLAUDE.md`/`README.md` and relevant code (read-only; via
`repo_file` or the local clone if present).

## 4. Plan → `run_update plan:{…} to: awaiting_plan_approval`
Plan = `summary`, `acceptanceCriteria` (ticket criteria verbatim + the user's clarifications),
`clarifications` (from step 2), `changes` (files + what), `checks`
(`[{name, run, cwd}]` — the repo's test/lint commands; they become allowlisted once approved), `risks`,
`questions`. Show it as a short list, then ask with **AskUserQuestion**: "Approve this plan?" → "Approve" /
"Change something" / "Cancel".
- Yes → `factory` `run_approve gate: plan` (Claude Code shows a confirmation; the user must accept).
- Changes requested → update the plan (`run_update to: planning`, then again).
- No → `run_cancel`.
After approval the build starts in step 5; the factory itself moves the ticket to its in-progress state.

## 5. Implement
`factory` `workspace_prepare` (repo, remoteUrl, defaultBranch). It verifies access and **immediately moves
the ticket to its in-progress state** (assignee ME, tag `claude-active`, "started building" comment); if that
update fails it refuses to build — show the error. Then edit files **only under `editHere`** (the worktree). Follow the repo's `CLAUDE.md`. Add/adjust tests for every behaviour change.

## 6. Checks
`factory` `run_checks`. Show each command, exit code and the key output lines. Failed → fix and run again
(state goes back to implementing). Never claim a check passed unless `allPassed: true`.

## 7. Independent review (limit from policy, default 2 fix cycles)
Launch the plugin's **reviewer** subagent with: runId, ticket id, acceptance criteria, approved plan summary.
It returns JSON. Record it with `factory` `review_record` exactly as returned.
- `changes_requested` → fix the findings, `run_checks`, review again.
- `blocked` (limit reached or `needs_human_review`) → show findings, stop. No PR.
- `approved` → continue.

## 8. Delivery
- `git_commit` (`#<id> <summary>`). Show the final summary: files changed, checks, review decision.
  Ask with **AskUserQuestion**: "Push branch <branch> and open a draft PR?" → "Push and open draft PR" /
  "Not yet". Yes → `run_approve gate: delivery`.
- `git_push`. `pushed: false` → show the error and stop (run is blocked; `/ipayout:runs` to resume).
- `repo_pull_request` `list` with that sourceRefName → if a PR exists use it; else `repo_pull_request_write`
  `create` (`isDraft: true`, `workItems: "<id>"`, title `#<id> <title>`, description: ticket link, changes,
  checks with exit codes, review decision + findings, risks, run id). `run_update pr:{id,url} to: updating_work_item`.
- `run_update pr` makes the factory move the ticket to its review state, tag `in-review`, and comment the PR
  link; the result is in `workItemUpdates` (show it truthfully). Then `run_update to: completed`.
- `git_push` also commits the change record `changes/<requester>/<date>-wi<id>.md` (who asked, criteria,
  plan, files, checks, review, approvals) — it ships in the PR, so the team tracks every request in git.
- Finish with `run_get` and show its `report` (truthful: failures are listed as failures).
