# Napkin Runbook

## Curation Rules
- Re-prioritize on every read.
- Keep recurring, high-value notes only.
- Max 10 items per category.
- Each item includes date + "Do instead".

## Execution & Validation
1. **[2026-12-22] `pnpm coverage` fails when coverage < 80% global threshold**
   Do instead: run tests first (`pnpm test`), then inspect v8 coverage report per file; write vitest tests for files with 0%/low coverage (cli/CliCommands.ts, cli/JobCommands.ts, scripts/claude_invoke/*, scripts/state/*, scripts/claude_setup/*, scripts/retry/*) until statements/functions/branches/lines all ≥80%.
2. **[2026-12-22] Fix 47 lint errors across 43 test files**
   Do instead: run `npx eslint '**/*.ts'` to surface all issues; use `--fix` for auto-fixable prettier issues; manually replace `as any` / `import()` type annotations with typed imports/unknown; rename unused vars with `_` prefix; fix import ordering. All 47 problems (45 errors + 2 warnings) resolved, eslint clean, 366/366 tests pass.

## Shell & Command Reliability
1. **[2026-12-22] All coverage/test commands run in .github/workflow-src/**
   Do instead: `cd .github/workflow-src` before `pnpm test` / `pnpm coverage` / `npx vitest run ...`; package.json and vitest.config.ts live there.

5. **[2026-12-22] ESLint rule: `unused-imports/no-unused-vars` (vars: "all") cấm vars unused**
   Do instead: If a variable must be defined but remains unused (e.g., in destructuring test patterns), prefix with `_` and add `// eslint-disable-line unused-imports/no-unused-vars` comment before the line. (Example: `StateSchema.test.ts` destructured test keys).
