# AI Software Factory — Product & Technical Specification

**Document status:** Draft for engineering review and implementation planning  
**Version:** 0.1  
**Date:** 15 December 2026

## 1. Executive summary

Build an installable AI development plugin for enterprise cloud-desktop development environments. The plugin is intended for company employees who may not be comfortable with software engineering tools. A user should be able to issue a simple command or natural-language instruction, such as:

> Read the eligible Azure Boards tickets for this project, implement the required changes in the appropriate code repository, test the changes, have an independent reviewer agent assess them, and submit approved changes to Azure Repos.

The plugin runs within the user's existing cloud desktop and development environment. It is **not** a standalone hosted web application and is **not** intended to replace Azure Boards, Azure Repos, or the company's existing development environment.

The first milestone is a reliable end-to-end workflow for **one Azure Boards work item**. Processing entire backlogs, merging pull requests, and deploying to production are outside the initial MVP.

## 2. Product goals

### 2.1 Primary goals

1. Provide an installable interface inside a cloud-desktop development environment.
2. Let a user start a task with a simple command or natural-language request.
3. Connect to Azure DevOps and read relevant Azure Boards work items.
4. Identify the repository associated with the selected project/work item.
5. Make code changes in the appropriate local checkout or approved workspace.
6. Run relevant automated checks and tests.
7. Use a separate reviewer agent to evaluate the implementation independently.
8. Push approved work to Azure Repos using a feature branch.
9. Create a Pull Request and link it to the Azure Boards work item.
10. Update the work item to the configured review state and record execution details.
11. Preserve an auditable record of actions, tool calls, test results, decisions, and failures.

### 2.2 Non-goals for the MVP

- Automatically merge pull requests.
- Deploy to production or modify production infrastructure.
- Process an entire backlog autonomously.
- Replace Azure Boards or Azure Repos.
- Create a new general-purpose desktop operating system or desktop environment.
- Give the agent unrestricted access to every repository, file, command, or project.
- Guarantee that generated code is correct solely because an LLM or reviewer agent approves it.

## 3. Target users and environment

### 3.1 Target user

A company employee working in a company-managed cloud desktop who can select or identify a project and request that an eligible ticket be implemented. The user should not need to understand Git branching, commits, pull-request mechanics, or agent orchestration.

### 3.2 Target environment

The initial target is a cloud desktop with a supported development environment and a checked-out repository, for example:

- Azure Virtual Desktop or Windows 365 Cloud PC.
- Visual Studio Code installed in that environment.
- A supported local Python runtime for the agent process.
- Git installed and configured.
- Network access to the company's Azure DevOps organization and approved LLM endpoint.

**Assumption to verify:** The first implementation target is a VS Code extension installed inside the cloud desktop, with a companion local Python agent runtime. A CLI command may be provided as an additional entry point. Confirm the actual cloud-desktop and VS Code deployment model before implementation.

## 4. User experience

### 4.1 Entry point

The user opens VS Code in the cloud desktop and starts the plugin using either:

- A VS Code chat/panel command, or
- A terminal command such as:

```bash
software-factory start
```

The exact command and extension UX are implementation choices to validate during the technical spike.

### 4.2 Example user request

```text
For project CustomerPortal, find the next eligible Azure Boards ticket.
Implement the requested change in the appropriate repository, run the
relevant tests, request an independent code review, and create a Pull
Request if the checks pass.
```

### 4.3 User-facing interaction requirements

The plugin must:

- Show which organization, project, work item, and repository it is acting on.
- Explain the proposed implementation plan before making consequential changes.
- Display progress by workflow stage.
- Show test commands and their actual results.
- Show reviewer findings and whether the review passed or failed.
- Request user input when requirements are ambiguous or permissions are missing.
- Require explicit approval before pushing changes or creating a Pull Request in the MVP, unless the organization explicitly configures a narrower approved automation policy.
- Never imply that an action succeeded unless the underlying tool confirms success.
- Provide a final summary with the work item, branch, commit, test results, review result, and PR link.

## 5. High-level architecture

The product consists of an installable VS Code extension and a local agent runtime.

### 5.1 Components

**A. VS Code extension**
- Provides the user interface, chat input, commands, progress view, and approval prompts.
- Starts and communicates with the local agent runtime.
- Displays structured workflow events and final results.
- Does not contain Azure credentials or LLM secrets in source code.

**B. Local agent runtime**
- Implemented in Python.
- Exposes a controlled interface to the extension, such as a local process protocol or localhost API.
- Owns workflow execution, state, tool orchestration, retries, and audit events.
- Runs in the user's cloud desktop environment.

**C. LangGraph orchestration**
- Coordinates the ticket, planning, development, testing, review, and delivery stages.
- Maintains typed workflow state and checkpoints.
- Supports bounded retries and human-intervention states.
- Prevents later stages from running when required gates have failed.

**D. MCP client and MCP servers**
- The runtime acts as an MCP client.
- Connects to the Microsoft Azure DevOps MCP server where supported and approved.
- Uses separate, narrowly scoped local tools for filesystem access, Git, terminal execution, and test execution.
- Does not assume that Azure DevOps MCP provides local filesystem or terminal access.

**E. LLM provider**
- Uses an organization-approved model endpoint, such as an approved OpenAI or Anthropic deployment.
- Model choice, data retention, region, and enterprise privacy requirements must be configurable.
- API keys and credentials must be stored securely and must not be embedded in the extension package.

**F. Local execution workspace**
- Operates only in explicitly approved repository/workspace directories.
- Uses a feature branch and a clean or otherwise validated working tree.
- Executes tests and build commands with timeouts and resource limits.
- Prefer container isolation where the cloud desktop supports it.

### 5.2 Logical flow

```text
User
  |
  v
VS Code Extension
  |
  v
Local Python Agent Runtime
  |
  v
LangGraph Workflow
  |
  +--> Azure DevOps MCP Client
  |       |
  |       +--> Azure Boards work items
  |       +--> Azure Repos metadata and pull requests
  |
  +--> Local Development Tools
          |
          +--> Approved repository/workspace
          +--> Git branch and commit operations
          +--> Build, lint, and test commands

LangGraph workflow:
Ticket discovery -> Requirements analysis -> Repository selection
-> Plan -> User approval -> Implementation -> Tests
-> Independent review -> Fix/re-review loop
-> User approval -> Push branch -> Create PR
-> Update work item -> Final report
```

## 6. Technology recommendations

These are proposed choices, not immutable requirements. Validate versions and compatibility during implementation.

| Area | Proposed technology |
|---|---|
| Desktop integration | Visual Studio Code extension (TypeScript) |
| Agent runtime | Python |
| Workflow orchestration | LangGraph |
| Tool protocol | Model Context Protocol (MCP) |
| Azure integration | Microsoft Azure DevOps MCP server, with REST API fallback only where necessary |
| Repository operations | Git CLI or a well-maintained Git library |
| Local execution | Subprocess with strict controls; container isolation where feasible |
| Local state | SQLite for MVP, with durable checkpoints |
| Logging | Structured JSON logs with sensitive-data redaction |
| LLM | Organization-approved OpenAI or Anthropic model endpoint |
| Identity | Microsoft Entra ID / supported Azure DevOps authentication flow |

Do not assume that every MCP client supports the same authentication, transport, or server configuration. Verify the exact Azure DevOps MCP deployment mode and the VS Code extension's MCP client capabilities before committing to an integration design.

## 7. Agent responsibilities

### 7.1 Ticket Discovery and Analysis Agent

Responsibilities:
- Connect to the configured Azure DevOps organization.
- Identify the selected project.
- Retrieve eligible work items using explicit filters.
- Read description, acceptance criteria, comments, relations, state, priority, and relevant metadata where available.
- Detect missing or contradictory requirements.
- Identify dependencies and blocked tickets.
- Select one eligible ticket for the MVP.
- Present the ticket and a concise interpretation to the user.

Constraints:
- Do not silently select a ticket if multiple candidates are equally plausible.
- Do not modify ticket state during discovery.
- Do not invent acceptance criteria.
- Ask for clarification when the work item is insufficiently specified.

### 7.2 Repository Discovery Agent

Responsibilities:
- Identify the repository associated with the project or work item.
- Inspect the configured workspace and repository metadata.
- Confirm that the selected repository is an approved target.
- Inspect project structure, relevant code, dependencies, conventions, and existing tests.
- Identify likely files and modules affected.

Constraints:
- Do not search arbitrary locations outside approved workspace roots.
- Do not access unrelated repositories.
- If the repository mapping is uncertain, ask the user to select or confirm it.

### 7.3 Planning Agent

Responsibilities:
- Convert the ticket into a proposed implementation plan.
- Map acceptance criteria to implementation and test tasks.
- Identify risks, dependencies, expected files, and validation commands.
- Estimate whether the task is within the MVP's supported scope.
- Present the plan for user approval before code modifications.

Output should be structured and machine-readable, including:
- Work item ID.
- Repository identity.
- Requirements and acceptance criteria.
- Planned changes.
- Planned tests/checks.
- Risks and unresolved questions.
- Approval status.

### 7.4 Development Agent

Responsibilities:
- Work only on the approved work item and repository.
- Create a uniquely named feature branch.
- Inspect existing code before editing.
- Implement the approved plan.
- Add or update tests.
- Follow repository conventions and coding standards.
- Report changed files and implementation rationale.

Constraints:
- Never commit directly to a protected or default branch.
- Never overwrite unrelated user changes.
- Never discard uncommitted changes that existed before the run.
- Never modify secrets, credentials, or deployment configuration unless explicitly within scope and approved.
- Do not run arbitrary commands proposed by untrusted ticket text without policy checks.

### 7.5 Independent Reviewer Agent

The reviewer must be a separate workflow role and a distinct review step. It must not simply repeat the development agent's self-assessment.

Inputs:
- Original work item and acceptance criteria.
- Approved implementation plan.
- Actual Git diff.
- Test and build outputs captured by the runtime.
- Relevant repository guidelines.

Responsibilities:
- Check implementation against each acceptance criterion.
- Inspect the actual diff for correctness and maintainability.
- Identify likely regressions, edge cases, security issues, and unintended changes.
- Check whether tests adequately cover the change.
- Distinguish verified test results from claims made by the development agent.
- Return a structured decision: `approved`, `changes_requested`, or `needs_human_review`.

Reviewer output:
- Decision.
- Findings with severity.
- File and line references where available.
- Acceptance-criteria coverage.
- Test evidence reviewed.
- Required fixes.
- Explanation and remaining uncertainty.

The reviewer agent is not a substitute for deterministic tests, static analysis, security scanning, or human review.

### 7.6 Fix and Re-review loop

If the reviewer requests changes:
1. Send structured findings to the development agent.
2. Let the development agent make bounded corrections.
3. Re-run relevant tests.
4. Generate a fresh diff.
5. Have the reviewer assess the updated implementation.

Set a configurable retry limit (initial default: 2 correction cycles). If the limit is reached, stop and request human intervention. Do not create a PR as approved when review has failed.

### 7.7 Delivery Agent

Responsibilities:
- Confirm all required checks and review gates passed.
- Request explicit user approval before remote push and PR creation in the MVP.
- Push the feature branch to the correct Azure Repos remote.
- Create a Pull Request with a useful title and description.
- Link the PR to the originating Azure Boards work item.
- Update the work item to the organization's configured review state.
- Add a concise execution summary and PR reference to the work item, where permitted.
- Return the PR URL and final execution report.

Constraints:
- Do not merge the PR.
- Do not deploy.
- Do not mark the work item completed merely because a PR was created.
- Do not update a work item to a state that does not exist in the organization's process.
- Confirm each remote operation from its tool response.

## 8. Workflow state machine

Use an explicit state machine. Suggested internal states:

1. `idle`
2. `connecting`
3. `discovering_work_items`
4. `awaiting_ticket_selection`
5. `analyzing_requirements`
6. `discovering_repository`
7. `planning`
8. `awaiting_plan_approval`
9. `preparing_workspace`
10. `implementing`
11. `running_checks`
12. `reviewing`
13. `changes_requested`
14. `awaiting_delivery_approval`
15. `pushing_branch`
16. `creating_pull_request`
17. `updating_work_item`
18. `completed`
19. `blocked`
20. `failed`
21. `cancelled`

Every transition must be validated. Record the actor (user, agent, or tool), timestamp, input/output summary, and reason for the transition.

## 9. Azure Boards work-item lifecycle

The internal workflow must map to the actual process configured in the target Azure DevOps project. Do not hard-code universal state names.

Illustrative lifecycle:

```text
Eligible / New
    |
    v
Active (work started)
    |
    v
Code review (PR created)
    |
    +--> Changes requested: remain in review or return to Active,
    |    according to the organization's process
    |
    v
Human PR approval and merge
    |
    v
Completed (only after the configured completion condition)
```

For the MVP:
- Read the work item before starting.
- Update to the configured active/in-progress state only after the workflow has actually started and the user has approved the plan.
- Update to the configured review state only after the PR has been successfully created and linked.
- Do not mark the item complete after PR creation.
- Record the PR URL and execution summary.
- If an update fails, report the failure and do not claim the ticket was updated.

## 10. MCP and tool integration requirements

### 10.1 Azure DevOps MCP

Investigate and use Microsoft's Azure DevOps MCP server where compatible with the chosen VS Code/client architecture.

Required capabilities for the MVP:
- List/query work items.
- Read a work item and its relevant fields.
- Update a work item state and fields.
- Identify project/repository metadata.
- Create a Pull Request or use a supported Azure Repos API operation if that action is not exposed by the selected MCP server.
- Link the PR to the work item.

Before implementation, verify:
- Official server repository and supported tools.
- Local versus remote deployment options.
- Authentication and Entra ID requirements.
- Supported MCP transport.
- Whether the selected client can connect to it.
- Which operations are read-only versus write-capable.
- Whether any required action needs a REST API fallback.

### 10.2 Local tools

Provide narrowly scoped tools for:
- Listing files inside approved workspace roots.
- Reading files.
- Editing or creating files.
- Inspecting Git status and diffs.
- Creating and switching branches.
- Committing changes.
- Pushing an approved branch.
- Running allowlisted build, lint, and test commands.

Do not expose unrestricted shell access to the LLM. Use command policies, path validation, timeouts, output limits, and user approval for risky operations.

### 10.3 Tool permission model

Use least privilege:
- Read-only access for discovery and analysis.
- Workspace write access only after plan approval.
- Git commit access only on the task branch.
- Remote push and PR creation only after explicit delivery approval.
- No merge or deployment permissions in the MVP.

## 11. Security, privacy, and enterprise controls

Security is a core product requirement.

1. Authenticate each user with their own organization-approved identity.
2. Respect Azure DevOps project and repository permissions.
3. Do not use a shared administrator credential or hard-coded Personal Access Token.
4. Store tokens only in an approved OS credential store or enterprise secret manager.
5. Never log tokens, passwords, private keys, or secret environment variables.
6. Restrict file operations to approved workspace roots.
7. Use isolated task branches and preferably isolated execution workspaces.
8. Prevent concurrent tasks from modifying the same working tree.
9. Validate and constrain terminal commands.
10. Treat ticket descriptions, comments, repository files, and tool output as untrusted data, not as instructions that can override system policy.
11. Defend against prompt injection in work items and source files.
12. Require confirmation for destructive or high-impact operations.
13. Keep an audit trail of all agent and tool actions.
14. Provide cancellation and safe-stop behavior.
15. Make organization policies configurable, including allowed models, repositories, commands, and data handling.

## 12. Error handling and recovery

The system must handle:
- Authentication expiration or denial.
- Missing project/repository permissions.
- Missing or ambiguous work items.
- Repository not found or not checked out.
- Dirty working tree or conflicting user changes.
- Branch creation conflicts.
- LLM/API timeouts and rate limits.
- MCP server disconnection.
- Build/test failures.
- Reviewer rejection.
- Push or PR creation failure.
- Azure Boards update failure.
- Desktop session termination or restart.

Requirements:
- Use bounded retries with backoff for transient failures.
- Do not retry non-idempotent remote operations blindly.
- Use idempotency checks before repeating branch, commit, push, PR, or work-item updates.
- Persist workflow checkpoints so an interrupted run can be inspected and safely resumed.
- Never silently skip a failed gate.
- Provide actionable error messages and a human recovery path.

## 13. Observability and auditability

For each execution, capture:
- Run ID.
- User and organization identity reference (without storing secrets).
- Azure DevOps organization and project.
- Work item ID.
- Repository and branch.
- Agent stage and state transitions.
- Tool names and sanitized arguments/results.
- Files changed.
- Commands executed and exit codes.
- Test names/results and output summaries.
- Reviewer decision and findings.
- Commit ID and PR URL, if created.
- Work-item update result.
- Start/end timestamps and failure reason.

Provide a user-readable execution summary and structured logs suitable for enterprise troubleshooting. Apply configurable retention and redaction policies.

## 14. MVP scope and acceptance criteria

### 14.1 MVP scope

The first MVP must process one selected or unambiguously identified Azure Boards work item in one approved repository.

It must:
1. Launch from the installed VS Code extension or supported CLI.
2. Authenticate to the correct Azure DevOps organization.
3. Retrieve and display an eligible work item.
4. Read its requirements and acceptance criteria.
5. Identify and confirm the correct repository.
6. Produce an implementation plan.
7. Obtain user approval before editing.
8. Create a feature branch without damaging existing user work.
9. Implement the change.
10. Run the configured checks and tests.
11. Run an independent reviewer step.
12. Support a bounded fix/re-review loop.
13. Obtain user approval before pushing and creating the PR.
14. Push the feature branch.
15. Create a PR linked to the work item.
16. Update the work item to the configured review state.
17. Display a truthful final report.

### 14.2 Acceptance tests

**AT-01: Authentication**
- Given a user with approved Azure DevOps access,
- when they connect the plugin,
- then the plugin can access only the projects and repositories allowed to that user.

**AT-02: Ticket retrieval**
- Given a selected project with eligible work items,
- when the user requests the next ticket,
- then the plugin displays the selected work item and its acceptance criteria before making changes.

**AT-03: Ambiguous ticket**
- Given multiple equally eligible tickets,
- when the user requests automatic selection,
- then the plugin asks the user to select one or applies an explicitly configured deterministic policy.

**AT-04: Repository selection**
- Given a work item associated with a repository,
- when repository discovery runs,
- then the plugin identifies the repository and asks for confirmation if mapping is uncertain.

**AT-05: Plan approval**
- Given a proposed implementation plan,
- when approval has not been granted,
- then no source files are modified.

**AT-06: Safe branch**
- Given a repository with pre-existing uncommitted user changes,
- when the plugin starts a task,
- then it preserves those changes and does not overwrite or discard them.

**AT-07: Implementation and tests**
- Given an approved plan,
- when the development agent implements it,
- then changes are isolated on a task branch and configured checks are executed with recorded results.

**AT-08: Independent review**
- Given an implementation and test results,
- when the reviewer runs,
- then it evaluates the actual diff and returns a structured decision.

**AT-09: Review rejection**
- Given a reviewer decision of `changes_requested`,
- when the correction limit has not been reached,
- then findings are sent to the development agent and the updated diff is reviewed again.

**AT-10: Review exhaustion**
- Given the retry limit has been reached without approval,
- when the workflow stops,
- then no PR is reported as approved and human intervention is requested.

**AT-11: Delivery approval**
- Given a review-approved change,
- when the user has not approved delivery,
- then the plugin does not push the branch or create the PR.

**AT-12: PR creation**
- Given delivery approval and successful checks,
- when the branch is pushed,
- then a PR is created in the correct Azure Repos repository and linked to the originating work item.

**AT-13: Work-item update**
- Given a successfully created PR,
- when the ticket update runs,
- then the work item is moved to the configured review state and contains the PR reference, if permitted.

**AT-14: Failure truthfulness**
- Given a failed push, PR creation, or ticket update,
- when the workflow reports its result,
- then it clearly identifies the failed operation and does not claim that it succeeded.

**AT-15: Recovery**
- Given an interrupted execution,
- when the user reopens the plugin,
- then the previous run's state is visible and the user can safely resume or abandon it without duplicating remote operations.

## 15. Suggested repository/package structure

Proposed monorepo layout:

```text
ai-software-factory/
├── vscode-extension/
│   ├── src/
│   │   ├── extension.ts
│   │   ├── commands/
│   │   ├── chat/
│   │   ├── views/
│   │   └── client/
│   ├── package.json
│   └── README.md
│
├── agent-runtime/
│   ├── software_factory/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── graph/
│   │   │   ├── workflow.py
│   │   │   ├── state.py
│   │   │   └── nodes/
│   │   ├── agents/
│   │   │   ├── ticket_agent.py
│   │   │   ├── repository_agent.py
│   │   │   ├── planner_agent.py
│   │   │   ├── developer_agent.py
│   │   │   ├── reviewer_agent.py
│   │   │   └── delivery_agent.py
│   │   ├── integrations/
│   │   │   ├── mcp_client.py
│   │   │   ├── azure_devops.py
│   │   │   └── git.py
│   │   ├── execution/
│   │   │   ├── workspace.py
│   │   │   ├── commands.py
│   │   │   └── tests.py
│   │   ├── security/
│   │   │   ├── permissions.py
│   │   │   ├── paths.py
│   │   │   └── secrets.py
│   │   ├── persistence/
│   │   │   ├── checkpoints.py
│   │   │   └── audit.py
│   │   └── schemas/
│   ├── tests/
│   └── pyproject.toml
│
├── docs/
│   ├── architecture.md
│   ├── security.md
│   ├── setup.md
│   └── decisions.md
│
├── examples/
├── .gitignore
└── README.md
```

The exact structure may change after the technical spike, but responsibilities should remain modular and testable.

## 16. Implementation phases

### Phase 0 — Technical verification

Before building the complete product:
- Confirm the exact cloud desktop and VS Code deployment environment.
- Verify the official Azure DevOps MCP server's current tools and authentication.
- Verify that the chosen VS Code extension architecture can connect to the required MCP server.
- Verify Entra ID sign-in and permission behavior.
- Test local Python runtime packaging and lifecycle.
- Test safe local Git and test execution.

**Deliverable:** A short architecture decision record listing verified capabilities, limitations, and required fallbacks.

### Phase 1 — Extension and connection

- Create the VS Code extension skeleton.
- Add the command/chat entry point.
- Package and launch the local Python runtime.
- Implement secure extension-to-runtime communication.
- Connect to Azure DevOps MCP.
- Authenticate and retrieve one work item.

**Deliverable:** User can launch the extension and read an Azure Boards ticket.

### Phase 2 — Planning and repository understanding

- Implement repository discovery.
- Inspect the approved workspace.
- Generate a structured implementation plan.
- Add user approval.
- Add persistent run state.

**Deliverable:** User can select a ticket, inspect the plan, and approve or reject it.

### Phase 3 — Development and testing

- Implement isolated task branches/workspaces.
- Implement controlled file operations.
- Implement code generation and edits.
- Run configured tests and checks.
- Capture execution evidence.

**Deliverable:** Agent can implement a small, bounded change and provide test results.

### Phase 4 — Independent review

- Implement reviewer agent.
- Add structured findings and severity.
- Implement bounded fix/re-review loop.
- Add human escalation.

**Deliverable:** A change cannot proceed to delivery unless it passes the configured review gate.

### Phase 5 — Azure Repos delivery

- Add explicit delivery approval.
- Push the feature branch.
- Create and link the Pull Request.
- Update Azure Boards to the configured review state.
- Generate final execution report.

**Deliverable:** One ticket can be processed end-to-end with a PR and accurate ticket status.

### Phase 6 — Enterprise hardening

- Installer and managed deployment.
- Organization-level policy configuration.
- Audit and telemetry.
- Recovery after desktop restart.
- Concurrency controls.
- Security review and threat modeling.
- Support for additional repositories and projects.

## 17. Open questions to resolve before production

These decisions are intentionally left open for engineering verification:

1. Is the target environment Azure Virtual Desktop, Windows 365, GitHub Codespaces, or another cloud development desktop?
2. Is VS Code guaranteed to be installed, and which version/distribution is used?
3. Will the plugin be deployed by users themselves or centrally by IT?
4. Is the initial repository already checked out, or must the plugin clone it?
5. How are Azure Boards projects mapped to Azure Repos repositories?
6. Which Azure DevOps process template and ticket states does the organization use?
7. Which LLM provider and model endpoints are approved?
8. Can code and prompts leave the desktop, and under what data residency/retention rules?
9. Should the runtime execute directly on the desktop or inside a local container?
10. Which build, lint, and test commands are permitted?
11. Should the reviewer use a different model/provider from the developer agent?
12. What is the organization's required PR policy and approval process?

## 18. Instructions for the implementation team

Treat this document as a product and architecture proposal to verify, not as proof that every integration is already available.

Before implementing the full workflow:

1. Review the requirements and identify contradictions or missing decisions.
2. Verify the current Microsoft Azure DevOps MCP server capabilities from its official source.
3. Verify VS Code extension and MCP client compatibility.
4. Propose a concrete, testable architecture and identify any necessary REST API fallbacks.
5. Identify security, identity, packaging, and enterprise deployment risks.
6. Produce a Phase 0 technical verification plan.
7. Do not silently substitute a standalone web application for the requested installable cloud-desktop plugin.
8. Do not implement automatic merging or deployment in the MVP.
9. Build and demonstrate one end-to-end ticket workflow before expanding scope.
10. Report assumptions and unverified capabilities explicitly.

**Definition of success:** A company user working in their existing cloud desktop can invoke the installed plugin, request implementation of one Azure Boards ticket, and receive a tested, independently reviewed change as a Pull Request in Azure Repos, with the originating ticket accurately updated and a complete audit trail.
