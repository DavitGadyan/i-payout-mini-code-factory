# ipayout — AI Software Factory for Azure DevOps

**Pick a ticket on your Azure Board, and Claude turns it into a tested, independently reviewed draft pull request
— with you approving the plan and the delivery, and a human always merging.**

It's a plugin for **Claude Desktop** (Code tab; also works in Claude Code CLI and VS Code). It talks to Azure DevOps
only through **Microsoft's Azure DevOps MCP server**, signed in as *you*, so it can only see and change what you're
allowed to. Nothing about a company, a project or a credential is built in — it's a blueprint any organization can
install.

## What matters most

- **One ticket → one reviewed draft PR.** Claude reads the ticket, asks you about anything unclear, plans, codes,
  runs the tests, and opens a draft PR linked to the ticket. The ticket moves to *in progress* and *In Review* on its own.
- **Your own Microsoft sign-in, per session.** No tokens, no PATs, no git credentials, no app registration. The
  sign-in ends with the session, so shared or swapped laptops keep nothing.
- **Strict access.** You pick a project from the ones you can access; every step is limited to that project, your
  repositories and the ticket you approved. Creating, deleting, voting and merging are blocked by code, not by
  instructions.
- **You decide twice.** You approve the plan before anything changes and the delivery before anything is
  committed. A **critic** agent challenges both, and an independent **reviewer** agent checks the actual code.
- **Nothing is claimed that didn't happen.** Ticket states, commits and the PR are recorded from Azure DevOps's
  own answers. Every request is kept in the repo as a change record per requester, plus a full audit trail.

## How it works

Open **[docs/ipayout-phase1-architecture.html](docs/ipayout-phase1-architecture.html)** in a browser — an interactive
map of the whole process (numbered steps on the arrows; hover an icon to highlight its flow, click for details,
`+` tiles open to show their parts). It updates the original diagram in the Phase 1 proposal.

```
Ticket ① → /ipayout:start ② → Microsoft sign-in ③ → pick your project → read ticket ④ → clarify ⑤
→ plan → critic ⑥ → YOU APPROVE ⑦ → branch + ticket "in progress" ⑧ → code copied in through MCP ⑨
→ build + checks ⑩ → reviewer ⑪ → critic ⑫ → YOU APPROVE ⑬ → files committed through MCP ⑭
→ draft PR + reviewers @mentioned ⑮ → ticket "In Review" ⑯ → human review & merge ⑰ (comments → /pr-fix ⑱)
```

## Install on Claude Desktop (each user, ~5 minutes)

1. Have **Node.js LTS** (nodejs.org) and **Git** (git-scm.com) installed — most developer laptops already do.
   Restart Claude Desktop after installing them.
2. Claude Desktop → **Code** tab → **Select folder** → a work folder (e.g. `Documents/ai-work`).
3. Click **+** → **Plugins** → **Add marketplace** → enter **`DavitGadyan/ipayout-claude-plugin`** → **Browse plugins** → **ipayout** → **Install**.
   (Typing works too: `/plugin marketplace add DavitGadyan/ipayout-claude-plugin` then `/plugin install ipayout@ipayout-tools`.)
4. Claude asks for **Azure DevOps organization** — enter your company's organization (the part after `dev.azure.com/`).
5. Start a new session → **`/ipayout:start`** → sign in with your work account → pick your project →
   **`/ipayout:board`**, **`/ipayout:ticket`**.

Updates arrive from the same GitHub repository (Plugins → Manage → Update, or auto-update).
More detail: [docs/INSTALL.md](docs/INSTALL.md).

## Set it up for another organization (admin, once)

1. The Azure DevOps organization must be connected to **Microsoft Entra ID** (company orgs normally are).
2. Users install from **`DavitGadyan/ipayout-claude-plugin`**. To control updates yourself, fork it into your own repository and give users
   that URL instead. Product repositories stay separate.
3. Optional: install it for everyone through Claude managed settings (`extraKnownMarketplaces` + `enabledPlugins`).
4. In each product repository, add `.ipayout.json` with the allowed check commands and the PR reviewers, and a
   `CLAUDE.md` with the repo's rules.
5. Recommended: add an **In Review** state (category *Resolved*) to your process — `/ipayout:admin` walks you through it.

Step-by-step: [docs/COMPANY_SETUP.md](docs/COMPANY_SETUP.md).

## Commands

| Command | What it does |
|---|---|
| `/ipayout:start` | Microsoft sign-in, pick a project you can access, limit the session to it |
| `/ipayout:board` | Eligible tickets, work in progress, answered questions, draft PRs |
| `/ipayout:ticket [id]` | One ticket → approved plan → tested, reviewed draft PR |
| `/ipayout:pr-fix <repo> <pr>` | Act on PR review comments |
| `/ipayout:runs` | Run history and audit trail; resume or cancel |
| `/ipayout:history` | Every delivered request, grouped by who asked (CSV/Markdown export) |
| `/ipayout:setup` · `/ipayout:admin` | Readiness check · company setup checklist |

## Good to know

- Changes are delivered by creating or updating **text files**; deleting, renaming or binary files are left to a person.
- The temporary local copy holds up to 400 files per repository (adjustable in `plugins/ipayout/config.json`).
- **Approval mode** (plugin setting): *ask* (default) = one question before coding and one before delivery;
  *auto* = no stops, except when the critic blocks, checks fail, the review isn't approved or the ticket is unclear
  (reviewer = the ticket's author). In *ask* mode Claude also asks **who should review**, with people from Azure DevOps.
- Claude never publishes, approves or merges a PR.

## Repository

```
.claude-plugin/marketplace.json   marketplace "ipayout-tools"
plugins/ipayout/                  the plugin: skills, critic + reviewer agents, hooks, factory MCP, policy
docs/                             architecture map, company setup, user guide, specification, compliance
examples/payout-service/          small demo API (local example)
```

Tests: `node --test plugins/ipayout/tests/*.test.mjs` · Validate: `claude plugin validate plugins/ipayout`
