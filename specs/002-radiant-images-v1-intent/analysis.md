# Specification analysis report

**Feature 002 · 2026-11-26 · Iteration 2 · DEFERRED_REMAINING**

Contact now delivers the complete trimmed value when a visitor pastes text at a field limit. G1 remains open for the private session summary. The 30-day deadline must hold on an offline device whose clock is slow or moves backward. The [findings log](./findings.fixed.md) records the browser regression and previous findings.

| ID | Category | Severity | Location | Finding and disposition |
| --- | --- | --- | --- | --- |
| G4 | Coverage gap | High | FR-005 · T035–T040 · [Contact form](../../apps/web/app/components/forms/InquiryForm.tsx) · [browser tests](../../e2e/inquiry.spec.ts) | **Resolved.** Native input limits shortened valid pasted text before the shared schema could trim it. The form now validates the full draft. The browser cases check the values sent to the real API, provider acceptance, and a field error with zero sends for an overlong surname. |
| I1 | Inconsistency | High | [Delivery contract](./contracts/README.md), line 104 · [plan](./plan.md), line 71 · T073 | **Resolved.** The corrected contract matches T073 and the Settings validator. A qualifying trial requires at least ten starts, a distinct synthetic client summary per start and a confirmed receipt within five minutes for every start. |
| G1 | Coverage gap | High | FR-002e · T024, T032 · [application routes](../../apps/web/app/routes.ts) | **Deferred.** The private session page and grant endpoints are pending. T024 aligns browser and service clocks. For acceptance, establish a verified view, disconnect it and check that private fields disappear by the service deadline with a slow device clock and after a backward clock adjustment. The implementation needs a trustworthy time reference for that guarantee. |
| G3 | Coverage gap | Medium | FR-007 · T035 · [inquiry API test](../../apps/api/tests/inquiries.test.ts) | **Resolved for the implemented inquiry endpoint.** After one accepted inquiry, the same business fields with a rejected challenge return 400 `captcha_invalid`. With a fresh valid challenge they return 409 `duplicate`. Each repeat calls the verifier exactly once and sends zero messages. T035 can reuse the case when the form migrates to V1 field names. |
| A1 | Ambiguity | Medium | [External responsibilities](./spec.md), line 224 · [launch gate](./plan.md), line 215 · T070 | **Decision recorded.** On 2026-11-25 the owner confirmed that all five Pixieset capabilities must work before launch. T070 requires evidence on the studio’s plan for gallery passwords, download controls, favorites, gallery expiry and exclusion from search indexing. A failed or unverified capability keeps launch on hold. Verification is pending. |

## Coverage

Coverage here counts a task that specifies the work or its verification. Acceptance requires a recorded outcome.

| Requirement | Task coverage | Work or evidence |
| --- | --- | --- |
| FR-001 a–f | T020, T023–T024, T027, T031, T063i/T065i/T076i | Owner sharing, address confirmation, reviewed revision and key rotation |
| FR-002 a–f | T021–T024, T028–T032, T074 | Code delivery, history, expiry, per-browser verification and forgetting |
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
- Two findings were actionable in this run. G4 is resolved and G1 is deferred. I1, G3 and the owner decision for A1 carry forward from the previous run. The review found zero unresolved requirements decisions about Pixieset, critical issues, duplicate requirements or unmapped tasks.
- The plan addresses Principles I–VII. Foundation, full-stack, privacy, accessibility and operational evidence gates remain open as recorded in the plan. No new conflict requiring a constitution amendment was identified.

## Next actions

Before implementing the session page, establish how the browser will determine the service deadline while offline. In the real T024 journey, verify a summary, disconnect and check that the private fields clear at service expiry with a slow device clock. Repeat after a backward clock adjustment and on the first visible view of a returning tab. Verify the five Pixieset capabilities under T070 before launch.
