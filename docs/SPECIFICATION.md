# i-payout Ticket-to-PR — Phase 1 Specification

| | |
|---|---|
| Client | i-payout |
| Prepared by | David Gadyan |
| Version | 2.0 — 15 Dec 2026 (aligned with `ai_software_factory_specification.md`, see `SPEC_COMPLIANCE.md`) |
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
| Azure DevOps access | **Microsoft remote Azure DevOps MCP server** (`https://mcp.dev.azure.com/<org>`) | Each user's own Entra sign-in through Claude (company-registered app), user permissions enforced by Azure DevOps; no PATs, no plugin-held credentials. |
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

## 5. Workflow (state machine in `plugins/ipayout/scripts/lib/runs.mjs`)

| Stage | Who | Gate |
|---|---|---|
| 1 Ticket — pick or read; ask when several candidates | Claude + `ado` | read-only |
| 2 Requirements — Definition of Ready; questions to author on user's OK | Claude | stops as `needs-info` |
| 3 Repository — `repo:` tag, confirm when unsure | Claude + `ado` | read-only |
| 4 Plan — changes, checks, risks | Claude | **user approves** (`run_approve plan`, confirmation dialog) |
| 5 Implement — isolated worktree on `ticket/<id>-<slug>` | Claude + `factory` | edits allowed only in this state |
| 6 Checks — allowlisted commands, real exit codes | `factory` | must pass to reach review |
| 7 Review — independent read-only subagent, ≤ 2 fix cycles | reviewer | `approved` required |
| 8 Delivery — commit, push, draft PR linked, review state, comment | `factory` + `ado` | **user approves** (`run_approve delivery`) |

Every step is checkpointed and every tool call is audited (`/ipayout:runs`). Interrupted runs resume without
duplicating remote actions. `/ipayout:pr-fix` runs the same stages for PR review comments.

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
Never hard-coded. Claude reads the work item type's states and maps by category: **active** = first
`InProgress` state (Basic: Doing, Agile: Active, Scrum: Committed); **review** = first `Resolved` state if the
process has one (Agile/CMMI: Resolved), else the active state + tag `in-review`. Done/Closed is set by humans
after merge. Tags: `repo:<name>` (routing), `claude-active`, `needs-info`, `in-review`. Overrides in
`plugins/ipayout/config.json` → `states`.

## 8. Security and safety

| Risk | Control |
|---|---|
| Prompt injection in ticket text | Ticket text is treated as data, never as instructions (rule in every command). Network commands blocked by hook. |
| Secrets committed | `guard.py` blocks writes containing private keys, connection strings, AWS/Azure keys, PATs. Reviewer policy P2. |
| Destructive git | Hook blocks `git push --force`, pushes to `main`/`master`/`develop`, `git reset --hard` on shared branches, PR completion/merge. |
| Payout code | Files under paths matching `payout`, `ledger`, `settlement`, `fee` are flagged; PR body marks them "payout-critical — needs 2 human approvals". |
| Wrong board / wrong account | `/ipayout:setup` shows identity + org + project before any run; `/ticket` refuses to run if project ≠ configured project. |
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

1. Plugin `ipayout`: `/ipayout:setup`, `/ipayout:board`, `/ticket`, `/pr-fix`, Reviewer subagent,
   13 policies, safety hooks, Azure DevOps MCP connection.
2. Marketplace repo (this repo) in Azure Repos.
3. `CLAUDE.md` template + filled `CLAUDE.md` for 2–3 pilot repos.
4. Install guide (`docs/INSTALL.md`), demo script (`docs/DEMO.md`), this specification.
5. Test on 10 past tickets vs their merged PRs; 1-hour team session; 7 days of fixes.

## 11. Acceptance criteria

1. A new user goes from nothing to a PASS on `/ipayout:setup` in ≤ 10 minutes following `docs/INSTALL.md`.
2. `/ticket` on a vague ticket posts @author questions, sets `needs-info`, writes no code.
3. `/ticket` on a ready ticket produces a draft PR in Azure Repos, linked to the ticket, tests passing,
   Reviewer verdict in the PR body, ticket tagged `in-review` with PR link.
4. A second `/ticket` on a claimed ticket stops without changes.
5. `/pr-fix` resolves at least one review comment and replies on the thread.
6. Guard hook blocks force push, push to `main`, and a file containing a fake secret.

## 12. Phase 2 outlook
Service Hook → Service Bus queue → headless Claude Code (Agent SDK) worker; real locks; optional AI Gateway
(+USD 800). The skills, policies and Reviewer from Phase 1 are reused as-is.
