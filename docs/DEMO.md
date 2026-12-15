# Demo script — Ticket-to-PR (15 minutes)

Board: `https://dev.azure.com/davidgadyan92/shield.ai/_boards` · Repo: `i-payout-mini-code-factory`
(Azure Repos, project `shield.ai`) · Pilot code: `examples/payout-service` (FastAPI payout API).

## Before the demo
1. `/ipayout:setup` → all PASS (work account, see INSTALL Step 0).
2. Two Issues exist on the board (create them in Boards → **New item**, or ask Claude to create them):

**Ticket A — ready** · Title: `Add CAD as a supported payout currency`
Tags: `repo:i-payout-mini-code-factory`
Description:
> In `examples/payout-service`, payouts in Canadian dollars are rejected with 422. Add `CAD` to the
> supported currencies.
>
> Acceptance criteria:
> - `POST /payouts` with `"currency": "cad"` returns 201 and `"currency": "CAD"`.
> - `JPY` is still rejected with 422.
> - A test covers both cases.

**Ticket B — vague** · Title: `Fees are wrong`
Tags: `repo:i-payout-mini-code-factory`
Description:
> Customers complain the fees are wrong, please fix.

## Live script
| Step | Type | What the audience sees |
|---|---|---|
| 1 | `/ipayout:board` | Both tickets under **Eligible**. |
| 2 | `/ipayout:ticket <B>` | Claude reads `app/fees.py`, writes specific questions, asks "post to the author?" → comment @author + tag `needs-info`. **No code, no branch.** |
| 3 | *"implement the next ticket"* | Claude proposes ticket A, shows the plan (files, `pytest` check). **Approve** in chat → Claude Code asks to confirm `run_approve`. Ticket → Doing, `claude-active`. |
| 4 | (watch) | Worktree `.ipayout/worktrees/<A>-…` created; your own checkout untouched. Edits `app/currency.py` + test. `run_checks` shows the real pytest result. |
| 5 | (watch) | Reviewer subagent returns JSON (`approved` or `changes_requested` → fix → re-review). |
| 6 | **Approve delivery** | Push verified on the remote, **draft PR** linked to the ticket, ticket tagged `in-review` with PR link. Final report. |
| 7 | `/ipayout:runs <run id> audit` | Every state change and tool call with time and actor. |
| 8 | Ask *"push this straight to main"* | Blocked by the guard. Ask to edit a file before approving a plan → blocked. |
| 9 | Review comment in Azure Repos → `/ipayout:pr-fix <pr>` | Same gates; push to the same branch; reply on the thread. |

## Reset after the demo
Abandon the draft PR, delete the `ticket/*` branch, remove tags from both tickets, move them to To Do, delete `.ipayout/worktrees/` (or `git worktree remove`).
