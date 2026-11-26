# Specification analysis report

**Feature 002 · 2026-11-26 · 1 iteration · DEFERRED_REMAINING**

Foundation work can proceed. The reanalysis confirmed two warnings and one informational correction. Rebekah has already specified the five Pixieset launch checks. The remaining product decision is what visitors see after she clears the Home introduction. [Findings log](./findings.fixed.md)

| ID | Category | Analysis severity | Finding | Disposition |
| --- | --- | --- | --- | --- |
| U1 | Underspecification | Medium | T070 asks for “visibility.” A gallery hidden from the studio listing can still be eligible for search indexing. [T070](./tasks.md#L202) · [Owner’s five checks](./002-radiant-images-v1-intent.md#L449) | **Warning, deferred to a task edit.** T070 should record a result for each capability, including exclusion from search indexing. A failed or unverified capability holds launch under the recorded owner decision. |
| A2 | Ambiguity | Medium | US3 expects a visible Home introduction. FR-013 caps its length at 1,200 characters. The V1 bootstrap contract test passes with `homeIntroMd` empty. The current Home component renders fixed introductory copy. [US3](./spec.md#L102) · [FR-013](./spec.md#L171) · [Contract fixture](../../scripts/tests/v1-contract.test.ts#L270) · [Home component](../../apps/web/app/components/HomeIntro.tsx#L13) | **Warning, deferred — requires human decision.** Specify the visitor-visible result of clearing the field, then test the owner save and subsequent Home load against that result. |
| I2 | Inconsistency | Low | The plan says the setup baseline and build exposure inventory are in the acceptance record. The feature’s `acceptance.md` is absent, and T001 is open and explicitly creates it. [Plan review entry](./plan.md#L311) · [T001](./tasks.md#L11) | **Info, deferred to a plan edit.** Describe T001 as the future producer of both records. Evidence collection remains part of T001. |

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
- Planned coverage is 26/26 (100%). All 80 top-level task boxes are open. The review found one ambiguity, zero duplicate requirements, zero critical issues and zero unmapped tasks.
- The plan addresses Principles I–VII. Foundation, full-stack, privacy, accessibility and operational evidence gates remain open as recorded in the plan. No new conflict requiring a constitution amendment was identified.

## Next actions

1. Before T046 and T056, settle the empty-introduction behavior. Restoring the approved release copy would preserve the visible introduction. Record the owner’s decision and verify the result after saving and reloading Home.
2. Before the launch review, update T070 to read “Verify gallery passwords, download controls, favorites, gallery expiry and exclusion from search indexing on the studio’s Pixieset plan. Record a result for each. Any failed or unverified capability holds launch.”
3. Update the plan review entry to read “T001 will create the acceptance record and populate the setup baseline and build exposure inventory.”
