# Specification analysis report

**Feature 002 · 2026-11-26 · 1 iteration · DEFERRED_REMAINING**

Two findings remain open. G1 concerns the service deadline for displaying a private summary on an offline device. U1 concerns the wording of the Pixieset launch check. The owner has already decided which five capabilities must work. [Findings log](./findings.fixed.md)

| ID | Category | Severity | Location | Finding and disposition |
| --- | --- | --- | --- | --- |
| G4 | Coverage gap | High | FR-005 · T035–T040 · [Contact form](../../apps/web/app/components/forms/InquiryForm.tsx) · [browser tests](../../e2e/inquiry.spec.ts) | **Resolved.** Native input limits shortened valid pasted text before the shared schema could trim it. The form now validates the full draft. The browser cases check the values sent to the real API, provider acceptance, and a field error with zero sends for an overlong surname. |
| I1 | Inconsistency | High | [Delivery contract](./contracts/README.md), line 104 · [plan](./plan.md), line 71 · T073 | **Resolved.** The corrected contract matches T073 and the Settings validator. A qualifying trial requires at least ten starts, a distinct synthetic client summary per start and a confirmed receipt within five minutes for every start. |
| G1 | Coverage gap | High | FR-002e · plan, line 147 · T024, T032 · [session response schemas](./contracts/openapi.yaml#L1297) | **Deferred — requires human decision.** Verification returns an absolute expiry. A later authorized view returns the summary. The contract does not specify a service-time reference for the browser to use on either response. T024 synchronizes both clocks, so a browser that trusts a slow local clock can pass. Decide how the browser establishes the remaining lifetime and when it must clear the summary if elapsed time becomes uncertain. |
| G3 | Coverage gap | Medium | FR-007 · T035 · [inquiry API test](../../apps/api/tests/inquiries.test.ts) | **Resolved for the implemented inquiry endpoint.** After one accepted inquiry, the same business fields with a rejected challenge return 400 `captcha_invalid`. With a fresh valid challenge they return 409 `duplicate`. Each repeat calls the verifier exactly once and sends zero messages. T035 can reuse the case when the form migrates to V1 field names. |
| A1 | Ambiguity | Medium | [External responsibilities](./spec.md#L224) · [launch gate](./plan.md#L215) | **Decision recorded.** On 2026-11-25 the owner confirmed the five Pixieset capabilities required for launch. Account verification is pending. |
| U1 | Underspecification | Medium | [T070](./tasks.md#L202) · [owner’s five checks](./002-radiant-images-v1-intent.md#L449) | **Deferred to a task edit.** T070 calls the fifth capability “visibility.” A check of whether a gallery appears in the studio’s public listing could satisfy that wording without establishing exclusion from search indexing. Name the indexing check explicitly and record the outcome of each of the five checks. The fix-findings skill protects the task list from edits. |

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
- This run reviewed two open findings, resolved zero and deferred two. Requirement-to-task coverage is 26/26 (100%). There are zero critical issues, open ambiguity findings, duplicate requirements or unmapped tasks. G1 concerns verification within FR-002e. U1 concerns how the launch reviewer verifies the fifth Pixieset capability.
- The plan addresses Principles I–VII. Foundation, full-stack, privacy, accessibility and operational evidence gates remain open as recorded in the plan. No new conflict requiring a constitution amendment was identified.

## Next actions

Settle the time reference for both a newly verified session and a returning remembered browser. When T029–T032 provide the real API and page, extend T024 with independent service and device clocks. Check a device that starts behind and a clock moved backward after verification. At service expiry, an open offline tab must clear the private fields and prompt for verification. A background tab must show zero private fields on its first visible view. That browser journey remains unverified.

Suggested T070 wording for a task edit: “Verify gallery passwords, download controls, favorites, gallery expiry, and exclusion from search indexing on the studio’s Pixieset plan. Record a result for each. Any failed or unverified capability holds launch.”
