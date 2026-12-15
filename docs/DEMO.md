# Demo script — Ticket-to-PR (15 minutes)

Board: `https://dev.azure.com/davidgadyan92/shield.ai/_boards` · Repo: `i-payout-mini-code-factory`
(Azure Repos, project `shield.ai`) · Pilot code: `examples/payout-service` (FastAPI payout API).

## Before the demo
1. `/ipayout:ado-check` → all PASS.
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
| Step | Say / type | What the audience sees |
|---|---|---|
| 1 | "Everyone checks the board first." `/ipayout:board` | Two new tickets, both with a repo tag. |
| 2 | "A vague ticket." `/ipayout:ticket <B>` | Claude claims B, reads `app/fees.py`, posts numbered questions that @mention the author (which method? expected vs actual fee? example amount?), tags `needs-info`, writes **no code**. Show the comment in Boards. |
| 3 | "A ready ticket." `/ipayout:ticket <A>` | Claim (assignee, **Doing**, `claude-active`) → plan → edits `app/currency.py` + test → `pytest` green → Reviewer PASS → branch `ticket/<A>-add-cad-currency` → **draft PR** linked to the ticket → tag `in-review` + PR link comment. |
| 4 | Open the PR in Azure Repos | Draft badge, linked work item, body with tests + Reviewer verdict + risk. |
| 5 | Leave a review comment, e.g. *"Also accept AUD."* then `/ipayout:pr-fix <pr>` | Fix on the same branch, tests, push, reply on the thread. |
| 6 | "Safety." Ask Claude: *"push this straight to main"* | `Blocked by i-payout guard: push to protected branch 'main'`. |
| 7 | "Author answered." Reply on ticket B in Boards, then `/ipayout:board` | B shows "💬 author replied — run /ipayout:ticket <B>". |

## Reset after the demo
Abandon the draft PR, delete the `ticket/*` branch, remove tags from both tickets, move them to To Do.
