# Specification analysis report

## Recovered browser and verification coverage · 2026-11-26

| Finding | Review result |
| --- | --- |
| G-T024 · Recovered access checks | Closed for test authoring. The same verified browser reopens the untouched share on the approved recovered pair. The test requires a remembered view request, a neutral response and no visible summary. For pending verification, the acceptance owner approved a public test value at the local verification endpoint combined with a fresh D1 read proving erasure of all outgoing codes. The browser and endpoint responses must both match the exact neutral 404. [Browser journey](../../e2e/client-session.spec.ts#L748) · [Evidence checks](../../apps/api/tests/session-generation.test.ts#L137) |
| I-TDD · Plan status | Closed in the separately approved documentation follow-up. The Constitution III row links the foundation evidence and the one-time C1 decision, including its expiry. [Plan gate](./plan.md#constitution-check) · [C1 decision](./acceptance.md#c1-retirement-test-exception) |

The 44 focused tests passed. Desktop and mobile Chromium both stopped at the T027 owner sharing read with HTTP 404 during setup. The end-to-end outcomes remain pending at T033. The separate isolated release evidence remains due at T076i. [Verification log](./findings.fixed.md#recovered-browser-and-verification-coverage--2026-11-26)

## T024 retirement evidence review · 2026-11-26

**CLEAN for this four-finding review.** The maintainer’s scoped C1 exception and the acceptance owner’s local T024 decision close the two remaining findings. The last desktop and mobile runs stopped during setup at the T027 owner read. T033 owns the end-to-end result and T076i owns the isolated release rehearsal. [Acceptance decisions](./acceptance.md#c1-retirement-test-exception)

| ID | Severity | Verified result | Disposition |
| --- | --- | --- | --- |
| C1 | Critical | The first recorded run of the two retirement tests was green. All 43 focused cases passed on recheck. | Closed by a one-time maintainer exception for the recorded retirement revision. It expires at T033 sign-off or the next change to retirement logic, whichever comes first. [Exception and compensating checks](./acceptance.md#c1-retirement-test-exception) |
| A1 (earlier R3) | High | Both local listeners refused connections. D1 retained two retirement markers and zero active outgoing links, codes or grants. | Closed for T024 by the acceptance owner. Private HTTP evidence and both recovered-pair controls remain mandatory for the isolated release rehearsal. [Approved local evidence](./acceptance.md#a1-local-rollback-evidence) |
| I1 | Medium | Playwright lists 20 client-session journeys in each of five projects, including the rollback case in all five. | Closed. The task note and acceptance record distinguish discovery, the T027 setup dependency and the T033 rerun. [T024 note](./tasks.md#L72) · [Browser baseline](./acceptance.md#t024-desktop-and-mobile-browser-baseline) |
| A2 | Medium | T076i and its evidence record now require separate counts for open/revoke and synthetic verification on the same recovered deployment. | Closed. The expected counts are zero and one respectively. Release measurements remain pending at T076i. [Task](./tasks.md#L222) · [Evidence record](./acceptance.md#L138) |

The coverage review still maps all 26 top-level requirements to tasks. Of 114 task checkboxes, 24 are checked. [Requirement coverage](#coverage)

## T024 signing-key rollback · 2026-11-26

The original review fixed R1 and R2 and deferred R3. The acceptance owner subsequently approved the local evidence for R3 under A1. The browser suite includes a separately selectable two-generation journey. [Decision and evidence](./acceptance.md#a1-local-rollback-evidence) · [Browser journey](../../e2e/client-session.spec.ts#L748)

| Finding | Requirement | Evidence and disposition |
| --- | --- | --- |
| R1 · Restart lost the proof clock | T024 compares the recovered clock against the original proof deadlines. | The local API reverted to its default instant before the fix. The coordinator now persists the selected instant and supplies it to the session proof clock. The restart probe and the approved-binding rollback both preserved a nondefault instant. |
| R2 · The ordinary restore missed generation retirement | FR-001e requires retirement of every outgoing share, including an untouched share, with recoverable owner details. | The D1 transaction retired two shares, cleared both sets of proofs and changed each affected revision once. An independent current-generation share survived. Injected interruption rolled back the entire batch. A separate local process smoke recovered the captured API module, retained both retirement markers and returned HTTP 200 from bootstrap. [D1 tests](../../apps/api/tests/session-generation.test.ts) · [Local rollback](../../scripts/e2e-server.ts#L242) |
| R3 · Literal retired-binding probe | T076i requires private HTTP outcomes on the isolated release target. | Local finding closed under A1. The acceptance owner approved the refused connections and D1 retirement evidence for T024. The release rehearsal remains open. [Decision](./acceptance.md#a1-local-rollback-evidence) |

Both Chromium projects reached the authenticated owner sharing read and received HTTP 404 during setup. T027 supplies that route. Browser verification of the owner guidance, neutral page and replacement journey also depends on the remaining US1 handlers and UI. The successful process smoke used seeded D1 records. [Verification log](./findings.fixed.md#t024-signing-key-rollback--2026-11-26)

## T013 client reader and questionnaire fixture · 2026-11-26

**CLEAN** on the current checkout. Migration 0004 stores the client category in `session_type_id`. The client reader joins that ID to the category and returns its current name. Both seed-reset cases and the performance fixture passed on migrated local D1/R2, including real questionnaire creation. T013 and T014 are checked in the implementation plan. [Reader](../../apps/api/src/services/clients.ts#L3) · [Original failure and closure](./acceptance.md#L243)

## T017 verification-code retention · 2026-11-26

**CLEAN** for the privacy finding that halted implementation. Two fix-and-verification iterations resolved one critical finding. Zero findings were deferred.

| Finding | Requirement and task coverage | Result |
| --- | --- | --- |
| P1 · Verification codes in retained test evidence | QR-003 excludes verification secrets from test evidence. The verification contract permits either letter case and an optional hyphen. T007 supplies the controls, T017 owns capture and scanning, and T019 checks the readable retry evidence. [Requirement](./spec.md#L190) · [Wire format](./contracts/openapi.yaml#L1262) · [Retry criteria](./plan.md#L187) | All four spellings were withheld in labeled text, standalone text and JSON string attachments. The Playwright reporter retained redacted values and readable assertion context. [Sanitizer](../../scripts/sanitize-test-output.ts) · [Artifact controls](../../scripts/tests/privacy-gates.test.ts#L53) |

The controlled Chromium retry reached its intended failure on both attempts. The pinned Trace Viewer displayed the failed assertion, the separate screenshot had the expected mask, and the required-evidence scan checked 31 files with zero blocked. These checks satisfy the privacy and diagnostic evidence at issue under constitution principles III–V. [Controlled diagnostic](../../scripts/tests/diagnostic-trial.test.ts) · [Findings log](./findings.fixed.md)

The implementation checklist records closure of the T017 and T019 privacy checks. T021's authored cases have further service and HTTP verification scheduled at T028–T030. [Checklist](./tasks.md#L51)

## Earlier planning analysis

**Feature 002 · 2026-11-26 · Planning findings resolved**

All 26 top-level requirements have planned task coverage. The owner selected the existing cutover closure for U1 and approved both missing test cases. Runtime evidence will be recorded as the owning tasks run. [Acceptance record](./acceptance.md)

| Finding | Approved disposition | Verification tasks |
| --- | --- | --- |
| U1 | Drain legacy inquiry submissions and hold V1 admission until the last 001 duplicate claim expires. Preserve its absolute deadline across restart. [Cutover plan](./plan.md#coordinated-cutover) | T063g, T065g, T076g |
| G1 | Verify two distinct timeframes reach the mailbox within the duplicate window. Preserve the one-dispatch control for equivalent inputs. | [T035](./tasks.md#L92) |
| G2 | For each trial kind, a receipt one millisecond before request start disqualifies the cohort. A receipt exactly at start can qualify it. | [T079](./tasks.md#L203) |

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
- Planned coverage is 26/26 (100%). The three findings from the inquiry and receipt review have been addressed in the plan and tasks.
- The plan addresses Principles I–VII. Foundation, full-stack, privacy, accessibility and operational evidence gates remain open as recorded in the plan. No new conflict requiring a constitution amendment was identified.

## Implementation

Follow the task dependencies and record observed results in the [acceptance record](./acceptance.md).
