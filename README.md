# i-payout mini code factory — Ticket-to-PR on Claude Code

Turn an **Azure Boards** ticket into a reviewed **draft pull request** in **Azure Repos**, from the Code
tab of **Claude Desktop**, with one command.

```
/ipayout:ticket 4821
  → claims the ticket (assignee + Doing + tag claude-active)
  → reads repo:<name> tag, clones the repo
  → not enough info? @mentions the author with questions, tag needs-info, stops
  → codes, runs tests, Reviewer subagent checks 13 policies (≤3 rounds)
  → pushes ticket/4821-<slug>, opens a DRAFT PR linked to the ticket, tag in-review
```

No server, no new Azure resources, no extra model bill: it runs on each developer's Claude seat and
talks to Azure DevOps through Microsoft's official MCP server. A human always merges.

## Quick start (developer)
1. Install **Git** and **Node.js 20+**.
2. Claude Desktop → Code tab → **+** → Plugins → Add marketplace:
   `https://dev.azure.com/<org>/<project>/_git/i-payout-mini-code-factory` → install **ipayout**.
3. Enter your Azure DevOps email when asked.
4. Run `/ipayout:ado-check` → sign in → all rows PASS.
5. Run `/ipayout:board`, then `/ipayout:ticket <id>`.

Full steps for admin and developers: **[docs/INSTALL.md](docs/INSTALL.md)**.
Demo script: **[docs/DEMO.md](docs/DEMO.md)**. Specification: **[docs/SPECIFICATION.md](docs/SPECIFICATION.md)**.

## Commands
| Command | Purpose |
|---|---|
| `/ipayout:ado-check` | Confirms you are signed in to the right organization, project, board and repos. |
| `/ipayout:board` | New tickets, tickets in progress, needs-info with replies, stale claims, draft PRs. |
| `/ipayout:ticket <id>` | Ticket → draft PR (or questions to the author). |
| `/ipayout:pr-fix <pr id>` | Act on PR review comments. |

## Repository layout
```
.claude-plugin/marketplace.json        marketplace "ipayout-tools"
plugins/ipayout/
  .claude-plugin/plugin.json           plugin manifest + per-user options (email, sign-in method, token)
  config.json                          team settings: organization, project, in-progress state
  .mcp.json, scripts/ado-mcp.mjs       Azure DevOps MCP server (@azure-devops/mcp), browser or PAT sign-in
  skills/{ado-check,board,ticket,pr-fix}/SKILL.md
  agents/reviewer.md                   read-only Reviewer, 13 policies
  reference/CONVENTIONS.md             tags, states, branch/PR rules, Definition of Ready
  hooks/hooks.json, scripts/guard.mjs  safety guard (force push, protected branches, secrets, network, merges)
  templates/CLAUDE.md.template         per-repo instructions for pilot repos
  tests/guard.test.mjs                 node --test plugins/ipayout/tests/guard.test.mjs
examples/payout-service/               demo FastAPI payout API (pilot target for the demo tickets)
docs/                                  contract, proposal, specification, install guide, demo
```

## Ticket conventions
- Tag every ticket with `repo:<exact Azure Repos name>`.
- Claude adds/removes `claude-active`, `needs-info`, `in-review`. Humans move tickets to Done after merge.
