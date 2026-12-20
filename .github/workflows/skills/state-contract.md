# State contract (SDLC state comment)

State is kept as structured JSON inside one hidden HTML comment on a single bot
status comment:

```html
<!-- sdlc-state: { ... } -->
```

## Schema (JSON)

Top-level object:

| key | type | meaning |
| --- | --- | --- |
| `version` | number | Schema version, e.g. `1`. |
| `issue` | number | Source issue number. |
| `phase` | string | SDLC phase: intake, requirements, design, security, implementation, test, review. |
| `auto_step` | number | Current step in the `/auto` role sequence (1-7). |
| `solutions` | array | One entry per solution PR. |
| `selected` | number or null | Chosen solution index, or null when not yet chosen. |
| `combined_pr` | number or null | Combined PR number, or null. |
| `remediation` | object | Remediation counters per solution/indexed by branch/id. |
| `updated_at` | string | ISO-8601 UTC timestamp of last state change. |
| `updated_by` | string | Job identity that last changed state (orchestrator or aggregation job id). |

Each `solutions[]` entry:

| key | type | meaning |
| --- | --- | --- |
| `id` | number | Solution index, starting at 1. |
| `branch` | string | Branch `sdlc/issue-<n>/sol-<id>`. |
| `pr` | number | Solution PR number. |
| `status` | string | open / choosing / selected / rejected / combined / failed / gate-fail. |
| `gate` | string | Gate result: pending / pass / fail / not-run. |
| `rounds` | number | Remediation rounds already spent (capped by `remediation_rounds`). |

## Rules

- Valid state comments are only those written by the bot and containing the exact
  marker `<!-- sdlc-state: ... -->` with a JSON object body.
- Every state write must pass JSON validation (parse and schema field check). If
  parsing fails or required fields are missing, treat state as invalid: fall back
  to reading labels + open PRs on the issue, report the corruption error to a
  human, and do not write until state is repaired.
- Only the orchestrator job and the aggregation job may update the state comment.
  Role jobs must not touch it, to avoid races between concurrent matrix jobs.
- All timestamps use `updated_at` in ISO-8601 UTC and `updated_by` names the job
  that made the change.
- A state comment replaces the previous one (same bot comment is edited in place);
  never append multiple state comments on the same issue.