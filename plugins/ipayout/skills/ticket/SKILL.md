---
name: ticket
description: Implement one Azure Boards work item end to end - pick or read the ticket, clarify with the user, plan (checked by the critic, approved by the user), build in an isolated worktree, run checks, independent code review, final critique, user approval, push, draft PR with reviewers notified. Use for "/ipayout:ticket 123", "implement the next ticket", "work on ticket 123".
argument-hint: "[work item id]"
---

# /ipayout:ticket — one ticket to a reviewed draft PR

Read `${CLAUDE_PLUGIN_ROOT}/reference/CONVENTIONS.md` first. All tools below are `factory` tools.
Call `status` (ORG, PROJECT, ME, policy, workspaceRoot). Show a stage marker per step: `[3/9 Plan] …`.
Report only what tools confirmed.

## 1. Ticket
- `$ARGUMENTS` has an id → use it. Else `board_query` and filter eligible tickets (type in
  `policy.eligible.work_item_types`, state category Proposed, unassigned, no Claude tags). One → propose it;
  several → AskUserQuestion with the top 4; none → stop.
- `work_item_get`. Stop if completed/removed or assigned to someone else / `claude-active` by someone else.
- `run_start` (workItemId, title, `requestedBy` = createdBy, `requestedAt` = createdDate, `url`).
  `resumed: true` → continue from its state (`/ipayout:runs` rules).

## 2. Clarify → `run_update to: discovering_repository`
Definition of Ready. Unclear → **AskUserQuestion** (≤4 questions, concrete options from the code/ticket,
recommendation first, plus "Ask the ticket author"). Answers → `clarifications [{question, answer, by: ME}]`
and the Clarified comment (`work_item_comment`). "Ask the author" → Questions comment with `mention`
[author], `work_item_tags add needs-info`, `run_update to: blocked`, stop.

## 3. Repository → `run_update repo:{name,id,remoteUrl,defaultBranch} to: planning`
`repo:` tag → `repo_list`. No tag → AskUserQuestion with the repos; then `work_item_tags add repo:<name>`.
`access_check`: repo needs `canDeliver`, work items `write`; else say exactly what is missing, `blocked`, stop.
Empty repo (`empty: true`) → the plan must set `initializeRepo: true`.

## 4. Plan → `run_update plan:{…} to: awaiting_plan_approval`
`summary`, `acceptanceCriteria` (ticket + clarifications), `clarifications`, `changes` (exact files under one
folder for this ticket), `checks [{name, run, cwd}]`, `risks`, `initializeRepo` if needed.
- Launch the **ipayout:critic** agent (stage `plan`, runId) → `critique_record` with its JSON.
  `block` → fix the plan (`run_update to: planning`, record again) or show it to the user.
- Show plan + critic points, then AskUserQuestion "Approve this plan?" → Approve / Change something / Cancel.
- Approve → `run_approve gate: plan` (Claude Code also asks to confirm). Cancel → `run_cancel`.

## 5. Build
- `initializeRepo` → `repo_initialize` (README with the ticket title).
- `workspace_prepare` (repo, remoteUrl, defaultBranch) — moves the ticket to in progress itself; if it
  refuses, show why and stop. Edit **only under `editHere`**, only the planned files.

## 6. Checks
`run_checks`. Show each command, exit code, key output. Fix until `allPassed: true`; never claim otherwise.

## 7. Code review (limit `policy.review.max_fix_cycles`)
Launch **ipayout:reviewer** (runId, ticket id, criteria, plan summary) → `review_record` as returned.
`changes_requested` → fix → `run_checks` → review again. `blocked` → show findings, stop.

## 8. Final critique and approval
- `git_commit` (`#<id> <summary>`).
- Launch **ipayout:critic** (stage `delivery`) → `critique_record`.
- Show: files, checks, review, critic points. AskUserQuestion "Push and open a draft PR?" → Push / Fix first
  / Not yet. Push → `run_approve gate: delivery`.

## 9. Deliver
- `git_push` (adds the change record). `pushed: false` → show error, stop.
- `pr_create` (runId, description: ticket link, what changed, checks with exit codes, review decision and
  findings, critic points, risks). It reuses an existing PR, adds and @mentions the reviewers, moves the
  ticket to review and completes the run. Show its `report` verbatim.
