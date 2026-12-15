# i-payout mini code factory — Ticket-to-PR on Claude Code

Turn an **Azure Boards** ticket into a reviewed **draft pull request** in **Azure Repos**, from the Code
tab of **Claude Desktop**, with one command.

```
/ipayout:ticket            (or: "implement the next ticket")
  → picks an eligible ticket (asks if several), reads acceptance criteria
  → not enough info? asks the author on the ticket, stops
  → plan → critic agent challenges it ──▶ YOU APPROVE → ticket moves to Doing
  → codes in an isolated worktree, runs allowlisted checks
  → independent read-only reviewer (≤2 fix cycles)
  → critic checks the result ──▶ YOU APPROVE → push → DRAFT PR linked to the ticket,
    reviewers @mentioned → ticket to In Review
  → truthful report + audit trail (/ipayout:runs)
```

**A blueprint for any company:** no organization, project, user or credential is built in. Everything in Azure
DevOps — tickets, branches, reading code, **committing the changes**, PRs — goes through **Microsoft's Azure DevOps
MCP server** with each user's own Microsoft sign-in (per session; nothing stored, no git sign-in, no app
registration). The user picks a project they can access, and every step is limited to that project, their
repositories and an approved run.
Three agents: developer, **critic** (plan + delivery), **reviewer** (code). A human always merges.

- Company admin: **[docs/COMPANY_SETUP.md](docs/COMPANY_SETUP.md)** (Entra app, publish, per-repo `.ipayout.json`).
- Users: **[docs/INSTALL.md](docs/INSTALL.md)**.

## Quick start (user)
1. Install **Node.js LTS** and **Git** (local diffs only).
2. Claude Desktop → Code tab → install **ipayout** from your company's plugin repo; enter the organization.
3. `/ipayout:start` → Microsoft sign-in opens → pick your project.
4. `/ipayout:board`, then `/ipayout:ticket`.

Full steps for admin and developers: **[docs/INSTALL.md](docs/INSTALL.md)**.
Demo: **[docs/DEMO.md](docs/DEMO.md)** · Specification: **[docs/SPECIFICATION.md](docs/SPECIFICATION.md)** · Spec compliance: **[docs/SPEC_COMPLIANCE.md](docs/SPEC_COMPLIANCE.md)**.

## Commands
| Command | Purpose |
|---|---|
| `/ipayout:start` | Microsoft sign-in (ado MCP), pick a project you can access, limit the session to it. |
| `/ipayout:setup` | Readiness check: prerequisites, sign-in, project access, board states. |
| `/ipayout:board` | Eligible tickets, in progress, answered questions, draft PRs, unfinished runs. |
| `/ipayout:ticket [id]` | Ticket → approved plan → tested, reviewed draft PR (or questions to the author). |
| `/ipayout:pr-fix <pr id>` | Act on PR review comments. |
| `/ipayout:runs` | Run history, audit trail, resume or cancel. |
| `/ipayout:admin` | One-time: add an In Review state to the board; show reviewers/settings. |
| `/ipayout:history` | Every delivered change request, grouped by requester; CSV/Markdown export. |

## Repository layout
```
.claude-plugin/marketplace.json        marketplace "ipayout-tools"
.ipayout.json                          allowlisted checks for this repo (read from the default branch)
plugins/ipayout/
  .claude-plugin/plugin.json           manifest + one option: organization
  config.json                          neutral policy only (no company data)
  .mcp.json                            ado = Microsoft Azure DevOps MCP (per-session Microsoft sign-in) + factory (local)
  scripts/ado-mcp.mjs                  starts @azure-devops/mcp for the configured organization
  scripts/factory-mcp.mjs              session, run gates, scratch workspace, checks, diff, delivery list, change record
  scripts/lib/{settings,runs,git}.mjs  shared code
  scripts/lib/session.mjs              per-session org/project/repos chosen by the user
  scripts/lib/evidence.mjs             ticket/branch/PR results taken from real Azure DevOps responses
  scripts/lib/ledger.mjs               change-request records committed as changes/<requester>/…
  scripts/guard.mjs                    PreToolUse: safety rules, Azure DevOps scope gates, workflow gates, approvals
  scripts/audit.mjs                    PostToolUse: session context, Azure DevOps evidence, audit trail
  scripts/session-end.mjs              SessionEnd: forget the session context
  skills/{start,setup,board,ticket,pr-fix,runs,history,admin}/SKILL.md
  agents/critic.md                     adversarial critic: plan before approval, result before delivery
  agents/reviewer.md                   independent read-only code reviewer, 13 policies, JSON decision
  reference/CONVENTIONS.md             tags, state mapping, PR rules, Definition of Ready
  tests/                               node --test plugins/ipayout/tests/*.test.mjs
examples/payout-service/               demo FastAPI payout API (local example only — never pushed to product repos)
docs/                                  COMPANY_SETUP, INSTALL, SPECIFICATION, SPEC_COMPLIANCE, DEMO, source documents
```

## Change tracking
Every delivered request is committed with its PR as `changes/<requester>/<date>-wi<id>.md`: who asked, when,
acceptance criteria, plan, files, checks, review and approvals. `/ipayout:history` reports them.

## Ticket conventions
- Tag every ticket with `repo:<exact Azure Repos name>`.
- Claude adds/removes `claude-active`, `needs-info`, `in-review`. Humans move tickets to Done after merge.
