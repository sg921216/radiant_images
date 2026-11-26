# Findings fixed log

**Radiant Images V1 · 2026-11-25 · `speckit-fix-findings`**

## Current run — sender evidence, browser expiry, gallery derivatives and Pixieset

| Iterations | Fully resolved | Deferred, including partially resolved | Final status |
| --- | --- | --- | --- |
| 2 | 1 | 3 | DEFERRED_REMAINING |

### Iteration 1

The saved report covered an earlier run. The four newer findings in the conversation supplied the input for this run. The repository prerequisite checker confirmed the active spec, plan and task list.

| ID | Severity | Evidence and disposition |
| --- | --- | --- |
| I1 | Warning | The Settings API returned 200 when ten timely receipts came from two client summaries. The API now requires the distinct summary count to equal the count of at least ten starts, with every receipt timely. The passing browser fixture now supplies ten distinct summaries. Tests cover two and nine summaries for ten starts, an impossible count of eleven, and a qualifying cohort. The remaining documentation discrepancy is in the [delivery contract](./contracts/README.md), line 104. |
| G1 | Warning | FR-002e requires an open offline summary to clear at expiry. T024 tests synchronized clocks. The route, grant endpoints and browser expiry behavior are still planned. The slow-clock and backward-clock cases need the real T032 session journey and a defined time reference. |
| G2 | Warning | A card URL in the full-size slot originally passed the response checker. The checker now verifies each derivative path against its containing photo ID and variant. The contract cases reject a wrong variant and a different photo ID on both versioned projections. The Worker test follows the real bootstrap URLs to isolated R2 objects containing three distinct byte sequences. |
| A1 | Warning | The Pixieset launch disposition depends on which capabilities Rebekah requires. The available specification records no decision for an unavailable capability. |

This focused run reproduced both failures.

```powershell
pnpm exec vitest run apps/api/tests/config.test.ts scripts/tests/v1-contract.test.ts --reporter=dot -t 'an enabled sender change|validate gallery shapes and derivative URLs'
```

After the changes, the expanded run passed all 135 tests in the three files.

```powershell
pnpm exec vitest run apps/api/tests/config.test.ts apps/api/tests/public.test.ts scripts/tests/v1-contract.test.ts --reporter=dot
```

### Iteration 2

Rechecked the evidence reader, its browser fixture, the real gallery response and contract checks against the spec, plan and tasks. G2 is closed. I1 is fixed in Settings and remains open only for the documentation discrepancy. The code-only edit scope leaves that wording to a separate documentation change. G1 requires the private summary implementation and A1 requires the owner's decision. The [latest analysis](./analysis.md) records the remaining work. No additional code change followed this review.

The full Vitest run passed all 456 tests in 70 files. Type checking, lint, the production build and formatting of the changed TypeScript files passed. The first Settings browser run passed four projects and found the pinned Firefox executable missing. After installing it, the same journey passed all five Playwright projects using the controlled provider. The artifact privacy check passed.

```powershell
pnpm exec vitest run --reporter=dot
pnpm typecheck
pnpm lint
pnpm build
pnpm exec playwright test e2e/settings.spec.ts --grep 'changing a verified sender'
pnpm security:artifacts
```

## Earlier run — response declarations and media types

| Iterations | Resolved | Deferred | Final status |
| --- | --- | --- | --- |
| 2 | 2 | 0 | CLEAN |

### Iteration 1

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

### Iteration 2

Rechecked the actual V1 operation declarations, shared social-label validation, response media-type handling and task coverage. G1 and I2 are resolved. The final [analysis](./analysis.md) retains one informational note about where T001 will record the baseline and exposure inventory. All 26 top-level requirements have planned coverage. All 80 implementation tasks and 34 lettered subtasks are open.

Full local verification passed: `pnpm exec vitest run --reporter=dot` ran 456 tests across 70 files, `pnpm typecheck` passed, `pnpm lint` passed, and Prettier accepted the three changed TypeScript files. Browser, deployed, live-mail and owner acceptance evidence is tracked by the feature tasks.
