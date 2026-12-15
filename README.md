# i-payout mini code factory — Ticket-to-PR on Claude Code

Turn an **Azure Boards** ticket into a reviewed **draft pull request** in **Azure Repos**, from the Code
tab of **Claude Desktop**, with one command.

```
/ipayout:ticket            (or: "implement the next ticket")
  → picks an eligible ticket (asks if several), reads acceptance criteria
  → not enough info? asks the author on the ticket, stops
  → plan  ──▶ YOU APPROVE
  → codes in an isolated worktree, runs allowlisted checks
  → independent read-only reviewer (≤2 fix cycles)
  → commit ──▶ YOU APPROVE → push → DRAFT PR linked to the ticket → ticket to review state
  → truthful report + audit trail (/ipayout:runs)
```

No server, no new Azure resources, no extra model bill: it runs on each developer's Claude seat and
talks to Azure DevOps through Microsoft's official MCP server. A human always merges.

## Quick start (developer)
1. Install **Git** and **Node.js 20+**.
2. Claude Desktop → Code tab → **+** → Plugins → Add marketplace:
   `https://dev.azure.com/<org>/<project>/_git/i-payout-mini-code-factory` → install **ipayout**.
3. Enter your Azure DevOps email when asked.
4. Run `/ipayout:setup` → sign in with your work account → all rows PASS.
5. Run `/ipayout:board`, then `/ipayout:ticket`.

Full steps for admin and developers: **[docs/INSTALL.md](docs/INSTALL.md)**.
Demo: **[docs/DEMO.md](docs/DEMO.md)** · Specification: **[docs/SPECIFICATION.md](docs/SPECIFICATION.md)** · Spec compliance: **[docs/SPEC_COMPLIANCE.md](docs/SPEC_COMPLIANCE.md)**.

## Commands
| Command | Purpose |
|---|---|
| `/ipayout:setup` | Checks prerequisites, sign-in, organization, project, board states, repos. |
| `/ipayout:board` | Eligible tickets, in progress, answered questions, draft PRs, unfinished runs. |
| `/ipayout:ticket [id]` | Ticket → approved plan → tested, reviewed draft PR (or questions to the author). |
| `/ipayout:pr-fix <pr id>` | Act on PR review comments. |
| `/ipayout:runs` | Run history, audit trail, resume or cancel. |
| `/ipayout:history` | Every delivered change request, grouped by requester; CSV/Markdown export. |

## Repository layout
```
.claude-plugin/marketplace.json        marketplace "ipayout-tools"
.ipayout.json                          allowlisted checks for this repo (read from the default branch)
plugins/ipayout/
  .claude-plugin/plugin.json           manifest + per-user options (email, sign-in, optional org/project)
  config.json                          team policy: org, project, eligible filter, states, approvals, limits
  .mcp.json                            two MCP servers: ado (Microsoft) + factory (local)
  scripts/ado-mcp.mjs                  starts @azure-devops/mcp with browser / azcli / pat sign-in
  scripts/factory-mcp.mjs              run state machine, worktree, checks, diff, commit, push (zero deps)
  scripts/lib/{settings,runs,git}.mjs  shared code
  scripts/lib/ado.mjs                  access verification (identity + permissions, read-only REST)
  scripts/lib/ledger.mjs               change-request records committed as changes/<requester>/…
  scripts/guard.mjs                    PreToolUse: safety rules + workflow gates + approval dialogs
  scripts/audit.mjs                    PostToolUse: audit trail
  skills/{setup,board,ticket,pr-fix,runs,history}/SKILL.md
  agents/reviewer.md                   independent read-only reviewer, 13 policies, JSON decision
  reference/CONVENTIONS.md             tags, state mapping, PR rules, Definition of Ready
  tests/                               node --test plugins/ipayout/tests/*.test.mjs
examples/payout-service/               demo FastAPI payout API (pilot target)
docs/                                  SPECIFICATION, SPEC_COMPLIANCE, INSTALL, DEMO, source documents
```

## Change tracking
Every delivered request is committed with its PR as `changes/<requester>/<date>-wi<id>.md`: who asked, when,
acceptance criteria, plan, files, checks, review and approvals. `/ipayout:history` reports them.

## Ticket conventions
- Tag every ticket with `repo:<exact Azure Repos name>`.
- Claude adds/removes `claude-active`, `needs-info`, `in-review`. Humans move tickets to Done after merge.
