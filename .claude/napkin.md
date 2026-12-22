# Napkin Runbook

## Curation Rules
- Re-prioritize on every read.
- Keep recurring, high-value notes only.
- Max 10 items per category.
- Each item includes date + "Do instead".

## Execution & Validation
1. **[2026-12-22] `pnpm coverage` fails when coverage < 80% global threshold**
   Do instead: run tests first (`pnpm test`), then inspect v8 coverage report per file; write vitest tests for files with 0%/low coverage (cli/CliCommands.ts, cli/JobCommands.ts, scripts/claude_invoke/*, scripts/state/*, scripts/claude_setup/*, scripts/retry/*) until statements/functions/branches/lines all ≥80%.

## Shell & Command Reliability
1. **[2026-12-22] All coverage/test commands run in .github/workflow-src/**
   Do instead: `cd .github/workflow-src` before `pnpm test` / `pnpm coverage` / `npx vitest run ...`; package.json and vitest.config.ts live there.

## Domain Behavior Guardrails
1. **[2026-12-22] Mock @octokit/rest and fs in vitest; never hit real GitHub API or real files**
   Do instead: use vi.mock('@octokit/rest') and vi.mock('fs') with vi.fn; inject mocks into constructors (StateManager, GhApiClient, CommandsModule); restore env vars in afterEach.
