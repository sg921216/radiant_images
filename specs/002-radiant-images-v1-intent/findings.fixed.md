# Findings fixed log

**Radiant Images V1 · 2026-11-25 · `speckit-fix-findings`**

| Iterations | Resolved | Deferred | Final status |
| --- | --- | --- | --- |
| 2 | 2 | 0 | CLEAN |

## Iteration 1

The active feature resolved through `python .specify/scripts/python/check_prerequisites.py --json --require-tasks --include-tasks`. Its spec, plan and tasks were present. This was the first saved analysis for the feature.

| ID | Severity | Observed before the fix | Change |
| --- | --- | --- | --- |
| G1 | Warning | Removing each of nine required response declarations from a copy of the V1 contract still passed the declaration checker. | Extended the [contract checker](../../apps/api/tests/helpers/contracts.ts) to require 404 for all four session POSTs, 429 for view, request-code and verify, and 502/504 for request-code. The [V1 regression cases](../../scripts/tests/v1-contract.test.ts) exercise every omission independently. The real document continues to pass, including forget without 429. |
| I2 | Warning | A valid mixed-case JSON media type with a charset was rejected. An `application/jsonp` response and a plain-text response with JSON mentioned in a parameter were accepted. All three bodies held valid JSON. | The checker now compares the media type before its parameters, ignoring case. The [response tests](../../scripts/tests/contracts.test.ts) exercise the valid and invalid types with the same declared 502 payload. |

The three FR-012 label controls (I1) passed before any code change. Forty supplementary Unicode characters were accepted by both OpenAPI and the shared social profile schemas, a 41-character label was rejected, and a blank label was rejected. These cases remain in the V1 contract suite.

The focused run before the fix had 12 failures and three passes. After the change, the same command passed all 15 cases.

```powershell
pnpm exec vitest run scripts/tests/contracts.test.ts scripts/tests/v1-contract.test.ts --reporter=dot -t 'client session .* must declare|social profile labels|declared JSON media type'
```

## Iteration 2

Rechecked the actual V1 operation declarations, shared social-label validation, response media-type handling and task coverage. G1 and I2 are resolved. The final [analysis](./analysis.md) retains one informational note about where T001 will record the baseline and exposure inventory. All 26 top-level requirements have planned coverage. All 80 implementation tasks and 34 lettered subtasks are open.

Full local verification passed: `pnpm exec vitest run --reporter=dot` ran 456 tests across 70 files, `pnpm typecheck` passed, `pnpm lint` passed, and Prettier accepted the three changed TypeScript files. Browser, deployed, live-mail and owner acceptance evidence is tracked by the feature tasks.
