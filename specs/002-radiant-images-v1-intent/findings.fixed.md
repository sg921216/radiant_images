# Findings fixed log

**Radiant Images V1 · 2026-11-26 · `speckit-fix-findings`**

## T017 verification-code retention · 2026-11-26

| Iterations | Findings resolved | Findings deferred | Final status |
| ---: | ---: | ---: | --- |
| 2 | 1 | 0 | CLEAN |

**P1 · Critical.** The artifact scanner reported success and left a synthetic verification code in a plain-text attachment in three of the four spellings accepted by the API. The uppercase, hyphenated control was withheld. The reporter and scanner used the same redaction rule. [Halted observation](./acceptance.md#L355) · [Verification contract](./contracts/openapi.yaml#L1262)

### Iteration 1

The original four-case reproduction had three failures. After adding controls for the reporter's sanitizer, letter-only and numeric codes, a standalone text value, preservation of ordinary diagnostic words and repeated redaction, the focused baseline had eight failures and three passes. The fix recognizes labeled values using the contract alphabet and treats a complete attachment value as sensitive when it matches a code. Both the reporter and the scanner use this handling. The two focused suites then passed all 31 tests. [Shared redaction](../../scripts/sanitize-test-output.ts) · [Reporter](../../scripts/private-test-reporter.ts) · [Scanner](../../scripts/privacy-gates.ts)

### Iteration 2

An additional check found the same exposure in a JSON string attachment and after a verification-code label on a separate line. Five focused cases failed. Extending the label match and preserving quotes around a redacted scalar fixed both forms. The scanner withheld all 12 independently written attachments across four spellings and three representations. Its output contained no fixture proof. [Scanner regressions](../../scripts/tests/privacy-gates.test.ts#L53) · [Sanitizer regressions](../../scripts/tests/sanitize-test-output.test.ts)

| Final verification | Observed result |
| --- | --- |
| Both focused Vitest suites | 33 passed. |
| Tooling project | 307 passed. The opt-in controlled diagnostic ran separately. |
| Controlled Chromium diagnostic | Both expected child failures occurred. The outer test passed the pinned Trace Viewer, masked screenshot and privacy checks. A separate scan checked 31 files and blocked zero. |
| Playwright HTML reporter | Inspected 16 retained attachments across all four spellings in an isolated run. Every value was redacted, JSON strings remained parseable and status messages remained readable. |
| Inherited browser evidence | Rescanned copies of the functional matrix and mobile reports. Both passed, with seven and five files checked respectively. |
| Workspace checks | Types, lint and formatting passed. The source privacy scan passed. |

The checked Chromium report, retry trace and masked screenshot are available locally under `.wrangler/t017-proof-spelling-59b838cf/`.

The extension-local PowerShell prerequisite script was absent. The repository's Python prerequisite checker resolved feature 002 and confirmed the required documents. [Latest scoped analysis](./analysis.md)

## Owner decision and planning closure · 2026-11-26

U1, G1 and G2 are resolved at the planning level. The owner chose to use the existing cutover closure until the last 001 inquiry duplicate claim expires. T063g, T065g and T076g cover its test, implementation and rehearsal. T035 now requires two dispatches for distinct timeframes, and T079 covers pre-start and exact-start receipt times in both trial kinds. Their executable acceptance evidence is due during implementation. [Plan](./plan.md#coordinated-cutover) · [Tasks](./tasks.md) · [Analysis](./analysis.md)

## Earlier run · Inquiry cutover and live-mail receipt checks

| Iterations | Findings resolved | Findings deferred | Final status |
| --- | --- | --- | --- |
| 1 | 0 | 3 | DEFERRED_REMAINING |

### Iteration 1

The saved report described the earlier Pixieset and setup-record review as clean. The subsequent review identified U1, G1 and G2 below. IDs in older log sections belong to those earlier reviews. The current analysis records the acceptance cases and the decision still needed. [Current analysis](./analysis.md)

| ID | Fix-findings level | Disposition and evidence |
| --- | --- | --- |
| U1 | Warning (high review priority) | Deferred for a cutover decision. The current service stores a keyed fingerprint of email and message for 120 seconds. The release plan must choose whether V1 checks live 001 claims or waits for them to expire before admitting inquiries. The first choice temporarily retains 001's broader matching rule. The second can prolong the write closure. [Current service](../../apps/api/src/services/inquiry.ts#L15) · [Cutover](./plan.md#L222) |
| G1 | Warning | Deferred to T035. A probe confirmed that both proposed timeframe inputs pass the V1 request contract and both are rejected by the current 001 handler schema before duplicate checking. The two-dispatch assertion needs the V1 form of the endpoint. The current analysis specifies both the distinct-timeframe case and its one-dispatch control. [T035](./tasks.md#L92) · [T038–T039](./tasks.md#L98) |
| G2 | Warning | Deferred to T079. The protected trial runner, its workflow and controlled-provider suite are planned in T079–T080. This checkout has no `finish` operation against which to observe the export count. The current analysis specifies pre-start rejection and exact-start acceptance for each trial kind. [Receipt contract](./contracts/README.md#L98) · [T079–T080](./tasks.md#L203) |

**Verification.** `pnpm exec vitest run apps/api/tests/inquiries.test.ts scripts/tests/v1-contract.test.ts --reporter=dot` passed 152 tests across two files. A separate inventory check counted 26 requirements, 80 top-level tasks and 34 lettered subtasks. The extension's PowerShell prerequisite script was absent. The repository's Python prerequisite checker selected feature 002 and confirmed its task list.

**Changes applied.** Updated the analysis and this log. No implementation fix was applied. The fix-findings skill reserves design decisions for human review and excludes edits to the spec, plan and task list. The loop stopped after the first recheck with all three findings still open.

## Approved documentation edits · U1 and I2 resolved

T070 now names all five Pixieset capabilities, including exclusion from search indexing. It requires an individual result for each and holds launch if any capability fails or remains unverified. The plan now states that T001 will create `acceptance.md` and populate the Setup baseline and Build exposure inventory. Both tasks remain open for evidence collection. The two wording corrections close the remaining findings. [T070](./tasks.md#L202) · [T001](./tasks.md#L11) · [Plan review entry](./plan.md#L311)

## Earlier run — two documentation findings

| Iterations | Resolved this run | Deferred | Final status |
| --- | --- | --- | --- |
| 1 | 0 | 2 | DEFERRED_REMAINING |

- **U1 · Warning.** T070 still calls the fifth Pixieset check “visibility.” The owner requires exclusion from search indexing and an individual result for all five checks. The correction belongs in `tasks.md`. [T070](./tasks.md#L202) · [Owner’s checklist](./002-radiant-images-v1-intent.md#L449)
- **I2 · Info.** T001 is open and the feature acceptance file is absent. The plan’s review entry describes the baseline and exposure inventory as already recorded. The correction belongs in `plan.md`. [Review entry](./plan.md#L311) · [T001](./tasks.md#L11)

The skill limits fixes to implementation code. Reanalysis confirmed both findings and matched all 26 requirements to task IDs. This iteration updated the two reports. [Analysis](./analysis.md)

**Rerun at `695285d` on 2026-11-26.** One iteration, zero resolved, two deferred (`DEFERRED_REMAINING`). U1 still requires the agreed search-indexing wording in T070. I2 still requires future tense in the plan because T001 is open and the acceptance file is absent. No implementation change was applicable. The recheck confirmed all 26 requirement mappings. [Analysis](./analysis.md)

## Owner clarification — Home introduction required

**A2 resolved in the specification and contract.** Rebekah requires an introduction before publishing Home. A blank or whitespace-only draft triggers a warning toast on Save. The draft stays editable and visitors continue seeing the last published introduction. T052 and T054 cover the API refusal and the owner correcting the draft. T061 delivers the editor warning. U1 and I2 remain open. [Owner scenario](./spec.md#L120) · [Home contract](./contracts/openapi.yaml#L1173)

The focused contract run (`pnpm exec vitest run scripts/tests/v1-contract.test.ts -t 'saving Home requires|legacy and V1 bootstrap routes'`) initially failed both cases because the owner request and published bootstrap accepted an empty introduction. After the schema change, `pnpm exec vitest run scripts/tests/v1-contract.test.ts --reporter=dot` passed all 130 tests. Browser acceptance remains due with the planned editor.

## Earlier run — V1 contract suite and deferred findings

| Iterations | Resolved | Deferred | Final status |
| --- | --- | --- | --- |
| 1 | 0 | 3 (2 warnings, 1 informational) | DEFERRED_REMAINING |

- **A2 · Warning · Deferred — requires human decision.** The contract permits an empty Home introduction. The visitor scenario still expects an introduction. The owner’s choice determines the acceptance case for the editor save and subsequent Home load. [Visitor scenario](./spec.md#L102) · [Home contract](./contracts/openapi.yaml#L1173)
- **U1 · Warning · Deferred to a task edit.** T070 uses “visibility” for the fifth Pixieset check. The recorded owner decision specifically requires exclusion from search indexing. The correction belongs in the protected task list. [T070](./tasks.md#L202)
- **I2 · Info · Deferred to a plan edit.** The plan describes existing setup evidence. T001 is open and will create the feature acceptance record. The correction belongs in the protected plan. [Plan review](./plan.md#L311) · [T001](./tasks.md#L11)

Ran `pnpm exec vitest run scripts/tests/v1-contract.test.ts --reporter=dot`. All 129 tests passed. The reanalysis matched all 26 requirements to existing task IDs. This iteration updated the reports and applied zero implementation fixes. [Analysis](./analysis.md)

## Earlier run — recheck of the three deferred findings

| Iterations | Resolved | Deferred | Final status |
| --- | --- | --- | --- |
| 1 | 0 | 3 (2 warnings, 1 informational) | DEFERRED_REMAINING |

### Iteration 1

| ID | Level | Result |
| --- | --- | --- |
| A2 | Warning | The existing V1 bootstrap test passed with an empty introduction. The current Home component supplies fixed copy. Rebekah’s decision on the published result of clearing the field is still needed before the editor and visitor test can assert that result. [Test fixture](../../scripts/tests/v1-contract.test.ts#L270) · [Home copy](../../apps/web/app/components/HomeIntro.tsx#L13) |
| U1 | Warning | The owner requires five passing Pixieset checks, including exclusion from search indexing. T070 still calls the fifth check “visibility.” The fix belongs in the protected task list. The account checks remain due at launch review. [T070](./tasks.md#L202) · [Owner’s checklist](./002-radiant-images-v1-intent.md#L449) |
| I2 | Info | The plan review row describes the setup records in the present tense. T001 is open and the feature acceptance file is absent. The wording fix belongs in the protected plan. [Plan review](./plan.md#L311) · [T001](./tasks.md#L11) |

**Verification.** Ran `pnpm exec vitest run scripts/tests/v1-contract.test.ts -t 'legacy and V1 bootstrap routes validate gallery shapes and derivative URLs'`. The selected test passed. The name filter skipped the other 128 cases. Reanalysis confirmed task coverage for all 26 top-level requirements. With no eligible implementation fix, the loop ended after this iteration. [Analysis](./analysis.md)

## Earlier run — Pixieset, Home introduction and setup evidence

| Iterations | Resolved | Deferred | Final status |
| --- | --- | --- | --- |
| 1 | 0 | 3 (2 warnings, 1 informational) | DEFERRED_REMAINING |

### Iteration 1

The saved report carried U1 forward. The latest analysis also identified A2 and I2. This run verified all three against the feature documents and reconciled the two reports. [Current analysis](./analysis.md)

| ID | Level | Evidence checked | Reason deferred |
| --- | --- | --- | --- |
| U1 | Warning | Compared T070’s “visibility” with the owner’s explicit requirement for exclusion from search indexing. [T070](./tasks.md#L202) · [Owner’s checklist](./002-radiant-images-v1-intent.md#L449) | The five acceptance checks are settled. Correcting the launch instruction requires editing `tasks.md`, which this skill protects. |
| A2 | Warning | US3 promises a visible introduction. The Home schema permits zero characters. The current Home route supplies its introduction directly. [Scenario](./spec.md#L102) · [Schema](./contracts/openapi.yaml#L1173) · [Current Home route](../../apps/web/app/routes/public/home.tsx#L10) | Deferred — requires human decision. The owner needs to define the published result of clearing the field before the editor and visitor acceptance case can encode it. |
| I2 | Info | Confirmed the feature’s `acceptance.md` is absent, T001 is unchecked and the plan describes both records in the present tense. [Plan review entry](./plan.md#L311) · [T001](./tasks.md#L11) | The wording correction belongs in `plan.md`, which this skill protects. T001 owns collection of the actual evidence. |

**Fixes and verification.** Updated the analysis and audit log. Recounted 26 top-level requirements, 80 top-level tasks and 34 lettered subtasks. The implementation test suite was not run because this iteration changed only these reports. With zero implementation fixes and all three findings accounted for, the loop stopped after one iteration.

## Earlier run — expiry design verified, Pixieset task wording deferred

| Iterations | Previously resolved, verified this run | New implementation fixes | Deferred | Final status |
| --- | --- | --- | --- | --- |
| 1 | 1 | 0 | 1 | DEFERRED_REMAINING |

### Iteration 1

- **G1 · Warning · Resolved in design.** Commit `40e9d05` supplied the missing service clock and original grant expiry on both verification and remembered views. T024 now specifies independent clocks and an offline boundary case. The saved analysis reflected the older contract. This run corrected the report and verified the new response shapes. Runtime acceptance remains open under T032–T033. [Plan](./plan.md#private-summary-expiry) · [Browser cases](./quickstart.md#private-summary-expiry-with-independent-clocks)
- **U1 · Warning · Deferred to a task edit.** T070 asks for “visibility.” The studio requires exclusion from search indexing, which needs its own result alongside passwords, download controls, favorites and expiry. The `speckit-fix-findings` skill excludes edits to `tasks.md`. The wording for the launch reviewer is recorded in the analysis. [T070](./tasks.md#L202) · [Owner’s five checks](./002-radiant-images-v1-intent.md#L449) · [Suggested wording](./analysis.md#next-actions)

**Verification.** All 11 checks passed using the repository’s contract validator against the declared HTTP 200 responses for view and verify. Each accepted a valid synthetic verified response and rejected each timestamp when omitted or supplied without milliseconds. View also accepted the minimal verification-required response. Browser behavior and the studio’s Pixieset settings still need their respective acceptance checks. [Response schemas](./contracts/openapi.yaml#L1297)

## Earlier run — offline session expiry and the Pixieset launch check

| Iterations | Resolved | Deferred | Final status |
| --- | --- | --- | --- |
| 1 | 0 | 2 | DEFERRED_REMAINING |

### Iteration 1

The saved analysis carried G1 forward. The subsequent read-only review identified U1 in the release task. Both were checked against the current repository.

| Finding | Disposition | Evidence and follow-up |
| --- | --- | --- |
| G1 · Warning · Offline session expiry | Deferred — requires human decision | Verification returns an absolute expiry. A remembered view returns the summary, and T024 synchronizes the service and browser clocks. Decide how the browser establishes remaining time from the service and when an uncertain clock requires fresh authorization. The React session page and Worker grant endpoints are pending. The acceptance case needs independent clocks, an offline tab and a background return. [Contract](./contracts/openapi.yaml#L1297) · [T024](./tasks.md#L71) · [Web routes](../../apps/web/app/routes.ts) · [API routes](../../apps/api/src/index.ts) |
| U1 · Warning · Pixieset launch wording | Deferred — requires a task edit | T070 says “visibility.” The owner’s decision specifies exclusion from search indexing. Account verification belongs to the studio’s launch review. The current release script reads the 001 task list. Changing that script would leave the 002 review instruction ambiguous. The fix-findings skill excludes edits to T070. The analysis records the exact proposed wording. [T070](./tasks.md#L202) · [Five checks](./002-radiant-images-v1-intent.md#L449) · [Release entry point](../../scripts/prepare-release.ts#L4) |

**Verification.** Source inspection confirmed the expiry response shapes, route registrations and release entry point. The run updated the two audit documents. Browser expiry and the studio’s Pixieset settings remain unverified.

## Earlier run — offline session expiry

| Iterations | Resolved | Deferred | Final status |
| --- | --- | --- | --- |
| 1 | 0 | 1 | DEFERRED_REMAINING |

### Iteration 1

**G1 · Warning · Deferred — requires human decision.** FR-002e sets the deadline for clearing a verified summary. T024 aligns the service and browser clocks. A device that starts behind or moves its clock backward while offline needs a trustworthy way to determine when the service would expire the grant. Verification returns an absolute expiry. The verified view on a later visit returns the summary. The contract leaves the time reference and the handling of uncertain elapsed time open. [Specification](./spec.md#L157) · [Plan](./plan.md#L147) · [Response schemas](./contracts/openapi.yaml#L1297)

**Verification.** Inspected the registered React routes and Worker handlers. The shared-session page and grant endpoints are pending, so the browser expiry case could not run. This iteration updated the analysis and audit only. G4, I1 and G3 retain their earlier resolutions, and T070 retains the recorded Pixieset launch check. [Web routes](../../apps/web/app/routes.ts) · [API routes](../../apps/api/src/index.ts)

## Earlier run — Contact field limits and offline session expiry

| Iterations | Resolved | Deferred | Final status |
| --- | --- | --- | --- |
| 2 | 1 | 1 | DEFERRED_REMAINING |

### Iteration 1

**G4 · Contact field limits · Resolved.** FR-005 applies limits after trimming. On the original Contact build, Chromium sent a shortened first name even though the trimmed name fit the limit. An 81-character surname was cut to 80 and the form sent it without showing a field error. Both cases failed in `pnpm exec playwright test e2e/inquiry.spec.ts --project=chromium-desktop --grep "inquiry field limits"`.

Removed the native length caps from the [Contact form](../../apps/web/app/components/forms/InquiryForm.tsx) so its existing shared schema validates the complete draft before dispatch. The [browser tests](../../e2e/inquiry.spec.ts) check the exact normalized values on the real request and one controlled-provider send. They also verify the visitor can correct an overlong surname in place, with zero sends.

**G1 · Offline session expiry · Deferred.** The [web routes](../../apps/web/app/routes.ts) and [API routes](../../apps/api/src/index.ts) still lack the private session page and grant endpoints. T024 aligns the clocks. The design decision for T032 is how a verified page establishes the service deadline and keeps it when the device clock changes offline. The acceptance case must exercise the real page with a slow clock, a backward adjustment and a return from the background.

### Iteration 2

Rechecked FR-005 against Contact’s input controls, the shared schema and the browser-to-API path. Rechecked FR-002e against the verified response contract, T024, T032 and the registered routes. G1 remains the only deferred finding. The previous run’s Pixieset decision and mailbox findings retain their recorded dispositions.

| Verification | Result |
| --- | --- |
| `pnpm exec playwright test e2e/inquiry.spec.ts` | 65 passed across desktop Chromium, Firefox and WebKit, plus mobile emulation in Chromium and WebKit. Includes both previously failing cases. |
| `pnpm exec vitest run --reporter=dot` | 457 passed across 70 files. |
| `pnpm --filter @radiant/web build` and `pnpm typecheck` | Both passed. |
| ESLint and Prettier on the changed TypeScript files | Both passed. |
| `pnpm security:artifacts` | Two files checked, zero blocked. |

## Earlier run — inquiry verification, sender evidence, Pixieset and browser expiry

| Iterations | Resolved | Deferred | Final status |
| --- | --- | --- | --- |
| 2 | 3 | 1 | DEFERRED_REMAINING |

### Iteration 1

The active feature was 002. The latest review carried forward G1, I1 and A1 and added G3. The saved report already recorded the gallery derivative finding G2 as resolved.

| ID | Severity | Finding and disposition |
| --- | --- | --- |
| G1 | Warning | **Deferred.** FR-002e requires offline expiry at the service deadline. T024 synchronizes the two clocks. The [web routes](../../apps/web/app/routes.ts) and [API](../../apps/api/src/index.ts) have no private summary view or grant endpoints yet. The design still needs a service-time reference that the browser can use after disconnect. Test a slow clock, a backward adjustment and a returning background tab on the implemented journey. |
| I1 | Warning | **Resolved.** With the user’s explicit authorization, corrected the single sentence in the [private delivery contract](./contracts/README.md#sharing-and-delivery). It now requires at least ten starts with a distinct synthetic client summary per start and a confirmed receipt within five minutes for each. T073 and the existing Settings validator require the same evidence. |
| G3 | Warning | **Resolved for the implemented inquiry endpoint.** Added a [Worker integration regression](../../apps/api/tests/inquiries.test.ts) that first establishes an accepted inquiry in local D1. A repeat with a rejected challenge receives the field-specific CAPTCHA refusal, and a repeat with a fresh valid challenge receives the duplicate refusal. Each repeat makes exactly one verification request. Only the first submission sends mail. The production handler already performs the checks in that order. |
| A1 | Warning | **Owner decision recorded on 2026-11-25.** All five Pixieset capabilities in T070 must work before launch. Verify gallery passwords, download controls, favorites, expiry and exclusion from search indexing on the studio’s plan. Any failed or unverified capability holds launch. Account verification remains open under T070. |

### Iteration 2

Rechecked FR-002e, FR-007, T024, T032, T035, T070 and T073 against their implementation and acceptance criteria. Compared the corrected contract with the trial instructions and all three numerical conditions in the Settings validator. The focused inquiry and sender-evidence tests both passed. The inquiry test passed on its first run against the existing handler. This change adds regression coverage for that behavior.

| Verification | Result |
| --- | --- |
| `pnpm exec vitest run --reporter=dot` | 457 tests passed across 70 files |
| `pnpm typecheck` | Passed |
| `pnpm exec eslint apps/api/tests/inquiries.test.ts` | Passed |
| `pnpm exec prettier --check apps/api/tests/inquiries.test.ts` | Passed |

The [latest analysis](./analysis.md) carries G1 forward. Its end-to-end evidence depends on the planned session implementation and expiry design.

## Earlier run — sender evidence, browser expiry, gallery derivatives and Pixieset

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
