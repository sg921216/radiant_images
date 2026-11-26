# Specification analysis report

**Feature 002 · 2026-11-26 · DEFERRED_REMAINING**

All 26 top-level requirements have planned task coverage. Three findings from the current review remain open. The earlier Pixieset and setup-record corrections are closed. The findings log distinguishes those earlier IDs from the IDs below. [Findings log](./findings.fixed.md)

## Open findings

| ID | Category | Severity | Finding | Recommended change |
| --- | --- | --- | --- | --- |
| U1 | Underspecification | High | The 001 duplicate key uses normalized email and message. V1 includes applicable session answers. The cutover procedure handles an old form posting to V1 but leaves open how an accepted 001 inquiry remains protected when its equivalent is submitted from the new form within 120 seconds. [001 key](../../apps/api/src/services/inquiry.ts#L15) · [FR-006–007](./spec.md#L162) · [Cutover](./plan.md#L222) | Choose a transition before T039. V1 can check the old key until its original expiry, which retains the broader 001 matching rule for those claims. Alternatively, the operator can keep inquiry admission closed until the last 001 claim expires. Rehearse the selected behavior with an accepted 001 send and an equivalent V1 form submission on opposite sides of cutover. |
| G1 | Test coverage | Medium | T034–T035 compare equivalent normalized answers. Their specified duplicate checks can pass when the fingerprint ignores a meaningful change to a visible timeframe. [T034–T035](./tasks.md#L91) | Within 120 seconds, submit two valid V1 requests with the same email and message and fresh challenges. Change only the business field `preferredTimeframe` from “early March” to “late March”. Require two 202 responses and two controlled-mail dispatches carrying the respective answers. On an independent fixture, retain the blank-versus-omitted control with one dispatch and a duplicate refusal. |
| G2 | Test coverage | Medium | The receipt contract requires elapsed time in the inclusive interval from zero to 300 seconds. T079 names the upper boundary and a late arrival. It leaves a pre-submission arrival untested. [Observation contract](./contracts/README.md#L98) · [T079](./tasks.md#L203) | For each trial kind, finish a valid ten-case controlled cohort with one matching receipt dated one millisecond before its request started. Require zero qualifying exports. Repeat on a fresh cohort with arrival exactly at request start and require one qualifying export. All other observations meet the contract in both runs. |

## Verification

The existing API inquiry and V1 contract suites passed all 152 tests. A separate read-only probe submitted G1's two input shapes to the V1 wire validator and the current handler's input schema. The wire validator accepted both. The current 001 schema rejected both before duplicate processing. The planned T080 runner, workflow and T079 tests are absent from this checkout, so the G2 cohort outcomes remain unverified. [Handler schema](../../packages/shared/src/schemas/inquiry.ts#L27) · [Validation order](../../apps/api/src/services/inquiry.ts#L13) · [Trial handoff](./tasks.md#L236)

## Coverage

Coverage here counts a task that specifies the work or its verification. Acceptance requires a recorded outcome.

| Requirement | Task coverage | Work or evidence |
| --- | --- | --- |
| FR-001 a–f | T020, T023–T024, T027, T031, T063i/T065i/T076i | Owner sharing, address confirmation, reviewed revision and key rotation |
| FR-002 a–f | T021–T024, T028–T033, T074 | Code delivery, history, offline expiry with independent clocks, per-browser verification and forgetting |
| FR-003 | T020–T025, T029–T033 | Authorized read-only projection and next-load edits |
| FR-004 | T021–T024, T028–T032 | Neutral refusals, rolling limits, resend and recovery |
| FR-005 | T034–T041 | Existing inquiry fields and current session types. G4 verifies trimmed limits through the current Contact form. |
| FR-006 | T034–T041 | Conditional due date, timeframe and child details |
| FR-007 | T035–T041 | Validation order, CAPTCHA, delivery and retry outcomes |
| FR-008 | T007, T017, T035, T039, T041 | Transient inquiry content and sanitized evidence |
| FR-009 | T042–T046, T053–T054, T059–T062 | Home hero, fallback, introduction and navigation |
| FR-010 | T006, T015, T042–T047 | Ordered and filtered galleries, General and direct category links |
| FR-011 | T006, T011–T015, T051, T056–T057, T060 | Stable category identities, dependencies, withdrawal and renaming |
| FR-012 | T048, T052, T054, T056, T058–T062 | Testimonial consent and ordering, social links and labels |
| FR-013 | T044, T049–T050, T052, T059–T062, T063f/T065f/T076f | Home and page editors, distinct metadata and structured business details |
| FR-014 | T005–T008, T015, T042–T050, T051–T062, T076 | Publication freshness, concurrent saves, failure and compatibility |
| QR-001 | T023, T033, T043, T054, T064, T067 | Accessibility across the four journeys |
| QR-002 | T050, T064, T068 | Mobile timing, response budgets and candidate measurements |
| QR-003 | T007–T008, T017–T018, T024, T033 | Private routing, response headers, sitemap and diagnostics |
| QR-004 | T020, T022, T027–T030, T051–T052, T057–T059, T069 | Owner authorization, failure signals and regression gates |
| QR-005 a–g | T003–T004, T012, T016, T063–T066, T076, T078 | Deletion, recovery, revisions, publication permission and cutover writes |
| QR-006 a–f | T019, T063–T066, T069, T071–T074, T076, T079–T080 | Inherited behavior, privacy approval, activation, suspension and release checks |
| SC-001 | T024, T033, T073, T077, T079–T080 | Two-client isolation and verification mailbox cohort |
| SC-002 | T035–T041, T063a/T065a, T071, T079–T080 | Inquiry field projection and delivery evidence for the deployed pair |
| SC-003 | T043–T047, T050, T075 | Discovery, preselection and first-time visitor cohort |
| SC-004 | T054, T062, T075 | Owner walkthrough and independent observation of publication |
| SC-005 | T033, T050, T064, T067–T068 | Page performance and manual accessibility verification |
| SC-006 | T044, T049–T050, T063f/T065f/T076f, T070, T072 | Script-free and hydrated content, sitemap, metadata and privacy wording |

## Metrics and constitution

- All 26 top-level requirements have task coverage (14 functional, six quality and six success criteria). The four compound requirements include 25 lettered clauses.
- The task inventory contains 80 top-level tasks and 34 lettered release subtasks. Setup, evidence, migration, testing and release tasks support the relevant story or an explicit constitution gate.
- Planned coverage is 26/26 (100%). All 80 top-level tasks and 34 lettered subtasks are open. The review identified one underspecified cutover rule and two test coverage gaps, with zero ambiguous requirements, duplicate requirements, critical issues or unmapped tasks.
- The plan addresses Principles I–VII. Foundation, full-stack, privacy, accessibility and operational evidence gates remain open as recorded in the plan. No new conflict requiring a constitution amendment was identified.

## Next actions

1. Record the U1 transition decision in the cutover plan before implementing T039. Exercise an active legacy claim with a controlled clock and check behavior at its original expiry.
2. Add the G1 pair to T035 at the V1 inquiry handler and the G2 pair to T079 at the protected trial runner. Record the observed outcomes when those paths are available.
