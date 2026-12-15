# Compliance — AI Software Factory specification v0.1 vs ipayout plugin v2.0.0

Source: `docs/ai_software_factory_specification.md` (+ client requests: per-user access verification, change tracking by requester). Status: **Done** = implemented and tested,
**Done (live)** = implemented, verified only against real Azure DevOps, **Adapted** = same requirement met with a
different component, **Open** = not in this version.

## Architecture (spec §5–6)
| Spec | Plugin | Status |
|---|---|---|
| VS Code extension UI | Claude Code plugin — runs in Claude Desktop (Code tab), the Claude Code VS Code extension and the CLI. Skills = commands, chat = natural language, permission prompts = approvals | Adapted |
| Local Python agent runtime + LangGraph | `factory` MCP server (`scripts/factory-mcp.mjs`, Node, zero deps) owns the state machine, checkpoints, gates and audit; Claude Code is the agent loop | Adapted |
| MCP client + Azure DevOps MCP | Claude Code is the MCP client of **Microsoft's Azure DevOps MCP server** (`@azure-devops/mcp`, per-user Microsoft sign-in, user permissions enforced by Azure DevOps) for boards, repos, code reading **and code delivery** (`repo_file_write`); local `factory` MCP for workflow gates (no credentials, no git remote) | Done |
| LLM provider configurable | Users' Claude seats; model chosen in Claude; reviewer `model` set in `agents/reviewer.md` | Done |
| SQLite state | JSON checkpoints (atomic write) + JSONL audit in `~/.ipayout/runs` | Adapted |
| Identity: Entra ID | Each user's own Microsoft sign-in in the MCP server process (ends with the session); no app registration, no PAT, no plugin-held credentials | Done |

## Agents (spec §7)
| Role | Where | Status |
|---|---|---|
| 7.1 Ticket discovery | `skills/ticket` step 1, `skills/board`; eligible filter in `config.json`; asks the user when several candidates; no state change during discovery | Done (live) |
| 7.2 Repository discovery | `repo:` tag → `repo_repository`; asks when uncertain; `workspace_prepare` only inside the workspace root | Done |
| 7.3 Planning (structured) | `run_update plan` requires summary, acceptanceCriteria, changes, checks; risks, questions | Done |
| 7.4 Development | isolated worktree + `ticket/<id>-<slug>` branch; edits gated to approved states | Done |
| 7.5 Independent reviewer | `agents/reviewer.md`: read-only, no shell, own evidence via `git_diff` + recorded checks; JSON decision `approved/changes_requested/needs_human_review`, severities, file/line, AC coverage | Done |
| 7.6 Fix/re-review loop, limit 2 | `review_record` counts cycles, `config.review.max_fix_cycles` (2); over limit → `blocked`, no PR | Done |
| 7.7 Delivery | `delivery_files` only after approved review + critic + delivery approval; each file committed with `ado repo_file_write`, verified against the reviewed content hash (`delivery_verify`); draft PR linked via `workItems`; review state from process | Done (tested with recorded responses; live run pending) |

## Workflow (spec §8–9)
| Spec | Plugin | Status |
|---|---|---|
| Explicit state machine, validated transitions, actor/time/reason | `scripts/lib/runs.mjs` (`STATES`, `NEXT`, `transition`) | Done |
| No hard-coded process states | mapping by state category from `get_type` (`reference/CONVENTIONS.md`) | Done (live) |
| Active state only after plan approval; review state only after PR; never Done | `skills/ticket` steps 4 and 8 | Done (live) |
| Failed update reported, not claimed | `workItemUpdates[{ok:false}]` shown as FAILED in `run_get` report | Done |

## Tools and permissions (spec §10)
| Spec | Plugin | Status |
|---|---|---|
| ADO: query/read/update work items, repo metadata, create PR, link | `ado` tools `wit_*`, `repo_*` | Done (live) |
| Local tools: files, git status/diff, branch, commit, push, allowlisted checks | `factory`: `workspace_prepare`, `git_diff`, `git_commit`, `git_push`, `run_checks`; checks allowlisted from default-branch `.ipayout.json` + user-approved plan | Done |
| No unrestricted shell for git | guard blocks shell git writes inside run workspaces | Done |
| Least privilege by stage | read-only until plan approval; edits only in worktree while implementing; push/PR only after delivery approval | Done |

## Security (spec §11)
| # | Plugin | Status |
|---|---|---|
| 1–3 own identity, ADO permissions, no shared/hard-coded token | per-user Microsoft sign-in via the MCP; plugin contains no org/project/user/credential (test `blueprint: no company-specific values`) | Done |
| 4 tokens only in OS store | Token only in the MCP server's memory for the session; no git credentials at all (delivery via MCP); the plugin stores none | Done |
| 5 never log secrets | `redact()` on all audit lines | Done |
| 6–8 workspace roots, isolated branches, no shared working tree | worktree per run under the workspace root; user checkout untouched | Done |
| 9 constrain commands | allowlisted checks, guard for network/credential/destructive commands | Done |
| 10–11 prompt injection | untrusted-data rule in every skill and the reviewer; network blocked; gates are deterministic hooks, not prompts | Done |
| 12 confirm high-impact | `run_approve` forces a Claude Code confirmation dialog | Done |
| 13 audit trail | PostToolUse hook logs every tool call of an active run + factory events | Done |
| 14 cancel / safe stop | `run_cancel`, `/ipayout:runs` | Done |
| 15 configurable policy | `config.json` (eligible filter, states, approvals, review limit, protected branches, timeouts) + managed settings | Done |

## Acceptance tests (spec §14.2)
| AT | Verified by | Status |
|---|---|---|
| 01 Authentication + access only to allowed projects/repos | `access_check` (identity, project, work-item and per-repo git permissions, admin allowlist) in `/ipayout:setup` and enforced in `workspace_prepare`; `tests/access.test.mjs` | Done (mocked) / live open |
| 02 Ticket retrieval | live run | Open (live) |
| 03 Ambiguous ticket → ask | skill rule | Open (live) |
| 04 Repository selection | skill rule | Open (live) |
| 05 No edits before plan approval | `tests/factory.test.mjs` | Done |
| 06 Preserve uncommitted user work | `tests/factory.test.mjs` | Done |
| 07 Isolated branch + recorded checks | `tests/factory.test.mjs` | Done |
| 08 Reviewer on actual diff, structured | `tests/factory.test.mjs` (gate), live (agent) | Done / live |
| 09 Changes requested → re-review | `tests/factory.test.mjs` | Done |
| 10 Review exhaustion → blocked, no PR | `tests/factory.test.mjs` | Done |
| 11 No push/PR before delivery approval | `tests/factory.test.mjs` | Done |
| 12 PR in correct repo, linked | push: `tests/factory.test.mjs`; PR: live | Partly done |
| 13 Work item → review state + PR ref | live | Open (live) |
| 14 Failure truthfulness | `tests/factory.test.mjs` (failed update shown as FAILED) | Done |
| 15 Recovery | `tests/factory.test.mjs` + `/ipayout:runs` resume rules | Done |

## Not in this version
- A custom VS Code extension and a Python/LangGraph runtime (replaced as described above).
- Container isolation for checks (worktree + timeouts + allowlist instead).
- Retention policy for audit logs (files kept until deleted).

## Client additions
| Request | Plugin | Status |
|---|---|---|
| Verify what each user can access | `factory` `access_check`: identity vs configured email, visible projects, work item read/write, per repo read / contribute / create branch / pull request, `config.allowed_repos`. A run refuses to start work on a repo the user cannot deliver to. | Done (`tests/access.test.mjs`, factory test) |
| Track every change request by requester | `git_push` commits `changes/<requester>/<date>-wi<id>.md` with the PR (requester, ticket, criteria, plan, files, checks, review, approvals, run id). `/ipayout:history` groups, filters, exports CSV/Markdown. One file per request → no merge conflicts. | Done (`tests/factory.test.mjs`) |

## Multi-agent (client request)
| Agent | Role | Gate |
|---|---|---|
| Developer (main session) | clarifies with the user (question dialogs), plans, codes in the worktree | — |
| Critic (`agents/critic.md`) | challenges the plan before plan approval and the finished change before delivery approval | `run_approve` needs `critique_record`; `block` needs the user's explicit override |
| Reviewer (`agents/reviewer.md`) | independent code review of the real diff and recorded checks | delivery needs `approved`; ≤ 2 fix cycles |
| Factory (MCP server) | does every Azure DevOps and git action, moves the ticket (Doing at build start, In Review at PR), notifies reviewers | deterministic state machine |

## Strict access control (client request)
| Layer | Enforcement |
|---|---|
| Azure DevOps | every `ado` call runs as the signed-in user; projects/repos listed are only those the user can see |
| Session scope | `/ipayout:start` → user picks one project; hooks refuse other projects and repositories not listed for the user |
| Write scope | `ado` writes only for an active, approved run: its ticket, its planned branch, exactly the reviewed files (`repo_file_write`, content hash checked), a **draft** PR, reviewers, comments. No create/delete/vote/complete/merge |
| Proof before code | branch creation + ticket update must succeed in Azure DevOps (recorded from the real responses) before the worktree exists |
| Truthful reporting | ticket/branch/PR results come only from recorded Azure DevOps responses |
