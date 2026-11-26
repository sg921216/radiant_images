# Specification analysis report

## T017 verification-code retention · 2026-11-26

**CLEAN** for the privacy finding that halted implementation. Two fix-and-verification iterations resolved one critical finding. Zero findings were deferred.

| Finding | Requirement and task coverage | Result |
| --- | --- | --- |
| P1 · Verification codes in retained test evidence | QR-003 excludes verification secrets from test evidence. The verification contract permits either letter case and an optional hyphen. T007 supplies the controls, T017 owns capture and scanning, and T019 checks the readable retry evidence. [Requirement](./spec.md#L190) · [Wire format](./contracts/openapi.yaml#L1262) · [Retry criteria](./plan.md#L187) | All four spellings were withheld in labeled text, standalone text and JSON string attachments. The Playwright reporter retained redacted values and readable assertion context. [Sanitizer](../../scripts/sanitize-test-output.ts) · [Artifact controls](../../scripts/tests/privacy-gates.test.ts#L53) |

The controlled Chromium retry reached its intended failure on both attempts. The pinned Trace Viewer displayed the failed assertion, the separate screenshot had the expected mask, and the required-evidence scan checked 31 files with zero blocked. These checks satisfy the privacy and diagnostic evidence at issue under constitution principles III–V. [Controlled diagnostic](../../scripts/tests/diagnostic-trial.test.ts) · [Findings log](./findings.fixed.md)

The implementation checklist still lists T017 and T019 as open. The new results support closing their reopened privacy check in the implementation workflow. T021 has its own remaining session-handler checks. [Checklist](./tasks.md#L51)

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
