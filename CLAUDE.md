# i-payout-mini-code-factory — rules for Claude

This repo holds (1) the `ipayout` Claude Code plugin (Ticket-to-PR for Azure Boards + Azure Repos) and
(2) the demo pilot service that tickets change.

## When working a ticket in this repo
- Code for tickets lives in `examples/payout-service/`. Follow `examples/payout-service/CLAUDE.md`.
- Test: `cd examples/payout-service && (test -d .venv || python3 -m venv .venv) && .venv/bin/pip install -q -r requirements.txt && .venv/bin/python -m pytest -q`

## When changing the plugin
- Plugin root: `plugins/ipayout/`. Validate: `claude plugin validate plugins/ipayout`.
- Tests: `node --test plugins/ipayout/tests/*.test.mjs` (guard + factory workflow end to end).
- Bump `version` in `plugins/ipayout/.claude-plugin/plugin.json` for every release.
