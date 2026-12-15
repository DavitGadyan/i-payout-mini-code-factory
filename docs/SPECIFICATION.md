# i-payout Ticket-to-PR — Phase 1 Specification

| | |
|---|---|
| Client | i-payout |
| Prepared by | David Gadyan |
| Version | 1.0 — 15 Dec 2026 |
| Source | `docs/contract.md`, `docs/i-payout_phase1_proposal.pdf` (9 Dec 2026) |
| Price / time | USD 1,500 fixed · 5 working days |

---

## 1. Mission

Turn an Azure Boards ticket into a reviewed **draft pull request** in Azure Repos, from inside the
**Claude Code tab of Claude Desktop**, with one command: `/ipayout:ticket <id>`.

Claude reads the ticket, finds the repository from the ticket's `repo:<name>` tag, decides whether the
ticket has enough information, asks the ticket author when it does not, writes and tests the change, has a
read-only Reviewer check it against the i-payout policies, and opens a draft PR linked to the ticket.
A human always reviews and merges.

### Goals
1. Developers (most are not deep technical users) get set up in **under 10 minutes** with no tokens, no
   environment variables and no command line.
2. Azure Boards stays the **single source of truth**: every step writes back to the ticket.
3. No new Azure resources, no server, no extra model bill — it runs on the team's existing Claude seats.
4. The Phase 1 skills, policies and Reviewer are reused unchanged in Phase 2 (automatic trigger).

### Non-goals (Phase 1)
- No automatic trigger (Service Bus / Service Hook) — a developer starts each run.
- No auto-merge, no deploys, no pipeline changes.
- No AI Gateway (safety hooks are used instead).

---

## 2. Users and roles

| Role | What they do |
|---|---|
| Ticket author (PM, support, dev) | Writes the Issue in Azure Boards and adds the tag `repo:<repository-name>`. Answers Claude's questions in the ticket comments. |
| Developer (Claude Desktop user) | Runs `/ipayout:board`, `/ipayout:ticket <id>`, `/pr-fix <pr>`. Reviews and merges the draft PR. |
| Admin (one person) | Publishes the plugin repo once, sets org + project, optionally pushes the plugin to all seats. |

---

## 3. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Work tracking | **Azure Boards** (Azure DevOps Services) | Client's existing tool. Basic or Agile process both supported. |
| Source control + PRs | **Azure Repos** (Git) | Client's existing tool. Draft PRs, work-item links. |
| Agent runtime | **Claude Code in Claude Desktop** (Code tab), CLI also works | Everyone already has Claude Desktop. |
| Model | Team's Claude subscription (Opus/Sonnet chosen by user) | No per-use API billing. |
| Azure DevOps access | **Microsoft Azure DevOps MCP server** `@azure-devops/mcp` (local stdio, via `npx`) | Official Microsoft server. Browser sign-in with the user's own Microsoft account — no PAT. |
| Packaging | **Claude Code plugin** `ipayout` in a private marketplace repo (this repo, hosted in Azure Repos) | One install; one version for the whole team; updates by `git push`. |
| Safety | Claude Code **hooks** (Node.js, no extra packages) + read-only **Reviewer subagent** | Blocks secrets, force pushes, merges, network calls. |
| Local git | git + Git Credential Manager (ships with Git for Windows / macOS Homebrew git) | `git push` to Azure Repos uses the same Microsoft sign-in. |
| Demo target | `examples/payout-service` — Python 3.11+ FastAPI + pytest | Small payout API so tickets can be demoed end to end. |

Requirements on each machine: Claude Desktop (signed in to a Claude Pro/Max/Team/Enterprise seat),
**Node.js 20+** (MCP server and hooks), **Git**. Nothing else.

---

## 4. Architecture

```
 Ticket author ──tags repo:<name>──▶ Azure Boards ◀──────────────┐ claim · questions · status · PR link
                                        │                         │
                         /board, /ticket│ (Azure DevOps MCP,      │
                                        ▼  browser sign-in)       │
                         ┌─────────── Claude Desktop (each developer) ───────────┐
                         │  Writer  = main Claude Code session                    │
                         │    ├─ plan → code → run tests locally                  │
                         │    └─ Reviewer subagent (read-only, 13 policies) ≤3x   │
                         │  Safety hooks (PreToolUse / SessionStart)              │
                         └────────────────────────────────────────────────────────┘
                                        │ git push (branch ticket/<id>-<slug>)
                                        ▼
                                   Azure Repos ──draft PR, linked to ticket──▶ Developer reviews & merges
                                        ▲
                         /pr-fix <pr> ──┘ (review comments / failed build → fix round)
```

State lives **only** in Azure Boards (assignee, state, tags, comments) and Azure Repos (branches, PRs).
Claude sessions share no other state.

---

## 5. Workflow

### 5.1 `/ipayout:ado-check` — "am I connected to the right board?"
Prints a PASS/FAIL table: signed-in identity, organization, project, team board, work item types and
states, repositories visible, local git remote. Run once after install and whenever something looks wrong.

### 5.2 `/ipayout:board` — what needs attention
Lists, for the configured project:
1. New unassigned Issues (with their `repo:` tag; flags tickets with no tag).
2. Tickets claimed by Claude (`claude-active`) and who holds them.
3. `needs-info` tickets where the author has replied since Claude's question.
4. Stale claims: `claude-active` for > 24 h with no PR.
5. Open draft PRs created from tickets.

### 5.3 `/ipayout:ticket <id>` — ticket to draft PR
1. **Read** the work item (title, description, acceptance criteria, tags, comments, author).
2. **Claim** — stop if assigned to someone else or already tagged `claude-active`. Otherwise assign to the
   current user, set state to the "in progress" state, add tag `claude-active`, comment "Claimed by Claude
   Code for <user>".
3. **Route** — read the `repo:<name>` tag; find that repo in Azure Repos; ensure a local clone (clone next
   to the current folder if missing). No tag → ask the author, `needs-info`, stop.
4. **Readiness check** — score the ticket against the Definition of Ready (§6). If not ready: post one
   comment that @mentions the author with numbered, specific questions; add tag `needs-info`; remove
   `claude-active`; stop.
5. **Overlap check** — list open PRs in the repo; warn if they touch the same files.
6. **Plan** → **code** on branch `ticket/<id>-<slug>` → **run tests** (from the repo's `CLAUDE.md`).
7. **Review** — Reviewer subagent checks the diff against `POLICIES.md`; up to 3 fix rounds.
8. **Draft PR** — push branch, open **draft** PR to the default branch, link the work item, PR body =
   summary, test evidence, Reviewer verdict, open risks.
9. **Write back** — comment with the PR link, tags `in-review` (remove `claude-active`).

### 5.4 `/ipayout:pr-fix <pr-id>`
Reads unresolved PR threads (and failed build status if present), fixes on the same branch, re-runs tests
and the Reviewer, pushes, replies to each thread with what changed.

---

## 6. Definition of Ready (used by the readiness check)

A ticket is ready when all are true:
1. Has a `repo:<name>` tag that matches a repository in the project.
2. States the **expected behaviour** (what should happen) — not only the symptom.
3. Has at least one **acceptance criterion** or example input/output.
4. Names the affected area (endpoint, screen, file, job) or it can be found unambiguously in the code.
5. No open contradiction between description and comments.

Questions to the author are short, numbered, and answerable in one line each.

---

## 7. Status mapping

| Step | Basic process (shield.ai demo) | Agile process | Tag |
|---|---|---|---|
| New | To Do | New | — |
| Claimed by Claude | Doing | Active | `claude-active` |
| Waiting for author | Doing (unchanged) | Active | `needs-info` |
| Draft PR open | Doing | Resolved | `in-review` |
| Merged | Done (human) | Closed (human) | — |

Repository routing tag: `repo:<exact Azure Repos name>`.
The mapping lives in one file (`plugins/ipayout/reference/CONVENTIONS.md`) so the
client can change it without touching the commands.

---

## 8. Security and safety

| Risk | Control |
|---|---|
| Prompt injection in ticket text | Ticket text is treated as data, never as instructions (rule in every command). Network commands blocked by hook. |
| Secrets committed | `guard.py` blocks writes containing private keys, connection strings, AWS/Azure keys, PATs. Reviewer policy P2. |
| Destructive git | Hook blocks `git push --force`, pushes to `main`/`master`/`develop`, `git reset --hard` on shared branches, PR completion/merge. |
| Payout code | Files under paths matching `payout`, `ledger`, `settlement`, `fee` are flagged; PR body marks them "payout-critical — needs 2 human approvals". |
| Wrong board / wrong account | `/ipayout:ado-check` shows identity + org + project before any run; `/ticket` refuses to run if project ≠ configured project. |
| Two developers, same ticket | Claim rule: assignee + `claude-active` checked before work; only pick unassigned tickets. |
| Credentials | No tokens stored by the plugin. Browser sign-in via Microsoft (MSAL) cached by the MCP server, or a PAT kept in the OS credential store; git uses Git Credential Manager. |

---

## 9. Configuration

| Where | Who sets it | Values |
|---|---|---|
| `plugins/ipayout/config.json` | Admin, once, before publishing | organization, project, in-progress state |
| Plugin options (Configure form) | Each user, once | **email** (required); sign-in method `browser` (default) / `pat` / `azcli`; token (only for `pat`, stored in the OS credential store) |

Browser sign-in requires a work/school (Entra ID) account. Organizations owned by a personal Microsoft
account (@gmail/@outlook) must use `pat`.

## 10. Deliverables

1. Plugin `ipayout`: `/ipayout:ado-check`, `/ipayout:board`, `/ticket`, `/pr-fix`, Reviewer subagent,
   13 policies, safety hooks, Azure DevOps MCP connection.
2. Marketplace repo (this repo) in Azure Repos.
3. `CLAUDE.md` template + filled `CLAUDE.md` for 2–3 pilot repos.
4. Install guide (`docs/INSTALL.md`), demo script (`docs/DEMO.md`), this specification.
5. Test on 10 past tickets vs their merged PRs; 1-hour team session; 7 days of fixes.

## 11. Acceptance criteria

1. A new user goes from nothing to a PASS on `/ipayout:ado-check` in ≤ 10 minutes following `docs/INSTALL.md`.
2. `/ticket` on a vague ticket posts @author questions, sets `needs-info`, writes no code.
3. `/ticket` on a ready ticket produces a draft PR in Azure Repos, linked to the ticket, tests passing,
   Reviewer verdict in the PR body, ticket tagged `in-review` with PR link.
4. A second `/ticket` on a claimed ticket stops without changes.
5. `/pr-fix` resolves at least one review comment and replies on the thread.
6. Guard hook blocks force push, push to `main`, and a file containing a fake secret.

## 12. Phase 2 outlook
Service Hook → Service Bus queue → headless Claude Code (Agent SDK) worker; real locks; optional AI Gateway
(+USD 800). The skills, policies and Reviewer from Phase 1 are reused as-is.
