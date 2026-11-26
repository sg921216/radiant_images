# Specification analysis report

**Feature 002 · 2026-11-25 · Iteration 2 · DEFERRED_REMAINING**

The current review follows the four findings reported in the conversation. The earlier review of response declarations and JSON media types is recorded separately in the [findings log](./findings.fixed.md). Two executable checks were corrected. One finding is fully resolved, and three retain follow-up work.

| ID | Category | Severity | Location | Finding and disposition |
| --- | --- | --- | --- | --- |
| I1 | Inconsistency | High | [Delivery contract](./contracts/README.md), line 104 · [plan](./plan.md), line 71 · T073 | **Partially resolved.** Settings requires at least ten starts, one distinct summary per start and a timely receipt for every start. The contract prose still permits two summaries. Update that sentence in a documentation change. The live trial runner belongs to T079–T080. |
| G1 | Coverage gap | High | FR-002e · T024, T032 · [application routes](../../apps/web/app/routes.ts) | **Deferred.** The private session page and grant endpoints are pending. T024 aligns browser and service clocks. For acceptance, establish a verified view, disconnect it and check that private fields disappear by the service deadline with a slow device clock and after a backward clock adjustment. The implementation needs a trustworthy time reference for that guarantee. |
| G2 | Coverage gap | Medium | FR-010 · T042 · [gallery contract cases](../../scripts/tests/v1-contract.test.ts) · [public API test](../../apps/api/tests/public.test.ts) | **Resolved.** Both versioned bootstrap contract checks reject a URL for the wrong variant or photo. The existing public API test follows each of the three returned URLs and compares its bytes with the corresponding stored derivative. The versioned V1 endpoint still has its planned story-level acceptance at T042. |
| A1 | Ambiguity | Medium | [Spec](./spec.md), line 224 · [plan](./plan.md), line 215 · T070 | **Deferred for Rebekah.** T070 lists passwords, downloads, favorites, expiry and visibility. The launch gate needs her decision on which are required and whether an unavailable capability blocks launch. |

## Coverage

Coverage here counts a task that specifies the work or its verification. Acceptance requires a recorded outcome.

| Requirement | Task coverage | Work or evidence |
| --- | --- | --- |
| FR-001 a–f | T020, T023–T024, T027, T031, T063i/T065i/T076i | Owner sharing, address confirmation, reviewed revision and key rotation |
| FR-002 a–f | T021–T024, T028–T032, T074 | Code delivery, history, expiry, per-browser verification and forgetting |
| FR-003 | T020–T025, T029–T033 | Authorized read-only projection and next-load edits |
| FR-004 | T021–T024, T028–T032 | Neutral refusals, rolling limits, resend and recovery |
| FR-005 | T034–T041 | Existing inquiry fields and current session types |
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
- Four findings were reviewed. Three retain open work, including one partially resolved finding. One ambiguity remains. No critical findings or duplicate requirements were identified.
- The plan addresses Principles I–VII. Foundation, full-stack, privacy, accessibility and operational evidence gates remain open as recorded in the plan. No new conflict requiring a constitution amendment was identified.

## Next actions

Align the private delivery contract with T073, carry the two device-clock cases into the private session journey, and record Rebekah’s Pixieset decision before closing T070. The 80 open implementation tasks retain their own acceptance criteria.
