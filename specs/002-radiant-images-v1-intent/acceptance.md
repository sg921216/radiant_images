# Radiant Images V1 acceptance evidence

## Setup baseline

On 2026-11-26 a clean checkout of `bfed491b7ad99422e07d10e144a664737dfddd3a` ran the [local quickstart](./quickstart.md#start-the-local-suite). The planning changes in `0b88bc2` have the same application, scripts and dependency lockfile. Local verification used separate web and API origins on loopback, synthetic provider adapters, and disposable D1 and R2 state.

| Check | Observed result |
| --- | --- |
| Runtime and install | Node 24.14.0, pnpm 12.18.0, Wrangler 4.162.0 and Playwright 1.65.1. Node 24 is an LTS line. A fresh `pnpm install --frozen-lockfile` installed 506 packages from the store. [Node release status](https://nodejs.org/en/about/previous-releases) |
| Local storage | `pnpm test:setup` applied 0001, 0002 and 0003 to the fresh local D1 database. The gallery smoke journey exercised the isolated media path. |
| Repository checks | `pnpm check` passed formatting, lint, types, 458 tests across 70 files and both production builds. API build used Wrangler dry-run. |
| Privacy and dependencies | `pnpm security:secrets` checked 528 files with zero blocked. `pnpm security:dependencies` returned zero known vulnerabilities. |
| Browser smoke | Browser installation succeeded. `pnpm e2e:smoke` passed all 24 desktop and mobile Chromium tests. These runs used browser emulation. |

### Production routing

The owner designates `radiantimagesct.com` as the production environment. People use the web UI. The browser calls a separate API origin. On 2026-11-26, read-only Cloudflare queries returned the following inventory for the zone.

| Surface | Worker | Public hostname observed |
| --- | --- | --- |
| Informational site and privacy policy | `radiant-images-branding` | `radiantimagesct.com` |
| Application web UI | `radiant-images-web` in the repository | Unassigned. The account listed no deployed Worker with this name. |
| Application API | `radiant-images-api` | Unassigned. Both workers.dev and preview URLs were disabled. |

The zone had zero Worker routes and one Worker custom-domain binding, the branding apex. Its Free plan had zero configured custom rules in the custom-firewall phase, leaving room for the planned two-host Block rule. Resolve and verify the actual web and API bindings before host-dependent deployment. Local tests use ports 4173 and 8787. [Cloudflare custom-rule allowance](https://developers.cloudflare.com/waf/custom-rules/#availability)

The local release configuration check now rejects reuse of one DNS name for both Workers, including port and trailing-dot variants, and reserves the branding apex. The previous check accepted all five conflicting pairs. After the change, all seven tests passed with `pnpm exec vitest run scripts/tests/release-gate.test.ts scripts/tests/release-config.test.ts`. The two application bindings still need verification in Cloudflare at deployment.

### Build exposure inventory

The archived frontend directories below are local loopback builds. Each build ID is the SHA-256 of its sorted file manifest. Each manifest line comprises the relative POSIX path, a tab, the lowercase SHA-256 of the file bytes and a newline. The archived bytes are repeatable inputs for predecessor tests. The 001 records describe their private delivery and approved build variables. [Private setup](../001-radiant-images-website/evidence/private-browser-setup-20261117.json) · [Private update](../001-radiant-images-website/evidence/private-build-update-20261117.json) · [Logo deployment record](../001-radiant-images-website/acceptance.md#L339)

| Build ID | Archived input under `.wrangler/private-browser/` | Observed service and dates | Public client portraits | Display deadline | Classification |
| --- | --- | --- | --- | --- | --- |
| `9d5c8641d48994f6cf0002e32df78537c29802c2b13db441a11313591cbcb578` | `web-client-before-aebde5d-20261117`, 55 files | Private rehearsal, 2026-11-17, no public serving dates established | None on the recorded private path | Unverified | `unknown` |
| `503337729f2a1f829909477138c4bd2987bf7e6d5f19c70ebf0aadcd2cbc43fd` | `web-client-before-logo-20261117`, 55 files | Private rehearsal update, 2026-11-17, no public serving dates established | None on the recorded private path | Unverified | `unknown` |
| `908088368deb731a358497c4f9a20e8711a1515e4aac1cd0fd06cdf9be510a60` | `web-client`, 57 files | Private logo update, 2026-11-17, no public serving dates established | None on the recorded private path | Unverified | `unknown` |

**Historical coverage remains open at promotion.** For the 001 application, the earliest serving boundary is unverified. Cloudflare audit reads covered 2026-11-12 00:00 through 2026-11-26 07:10 UTC. The zone activated on 2026-11-17 at 17:48 UTC. Current routes, the historical private rehearsals and the separately deployed branding Worker establish individual observations. A continuous record covering all possible web builds, alternate hosts and final legacy-cache clearance is still required to close the unidentified interval. T065a must keep V1 promotion blocked while that gap is open. The local baseline supplies no historical display-deadline proof.

## Verification index

Every row below is planned until its referenced tests or observations are recorded. The setup baseline above covers the inherited application.

| Requirement | User story | Checks | Evidence |
| --- | --- | --- | --- |
| FR-001 | 1 | T020, T023–T024, T027, T031, T063i/T065i/T076i | Worker and browser · Owner sharing, address confirmation, reviewed revision and key rotation |
| FR-002 | 1 | T021–T024, T028–T033, T074 | Worker and browser · Code delivery, history, offline expiry with independent clocks, per-browser verification and forgetting |
| FR-003 | 1 | T020–T025, T029–T033 | Worker and browser · Authorized read-only projection and next-load edits |
| FR-004 | 1 | T021–T024, T028–T032 | Worker and browser · Neutral refusals, rolling limits, resend and recovery |
| FR-005 | 2 | T034–T041 | API, schema and browser · Existing inquiry fields and current session types. G4 verifies trimmed limits through the current Contact form. |
| FR-006 | 2 | T034–T041 | API, schema and browser · Conditional due date, timeframe and child details |
| FR-007 | 2 | T035–T041 | API, schema and browser · Validation order, CAPTCHA, delivery and retry outcomes |
| FR-008 | 2 | T007, T017, T035, T039, T041 | API, schema and browser · Transient inquiry content and sanitized evidence |
| FR-009 | 3, 4 | T042–T046, T053–T054, T059–T062 | Browser and raw HTML · Home hero, fallback, introduction and navigation |
| FR-010 | 3 | T006, T015, T042–T047 | Browser and raw HTML · Ordered and filtered galleries, General and direct category links |
| FR-011 | 4 | T006, T011–T015, T051, T056–T057, T060 | Worker and editor · Stable category identities, dependencies, withdrawal and renaming |
| FR-012 | 3, 4 | T048, T052, T054, T056, T058–T062 | Worker and editor · Testimonial consent and ordering, social links and labels |
| FR-013 | 3, 4 | T044, T049–T050, T052, T059–T062, T063f/T065f/T076f | Raw HTML, editor and release · Home and page editors, distinct metadata and structured business details |
| FR-014 | 2–4 | T005–T008, T015, T042–T050, T051–T062, T076 | Browser, API and release · Publication freshness, concurrent saves, failure and compatibility |
| QR-001 | 1–4 | T023, T033, T043, T054, T064, T067 | Automated and human accessibility · Accessibility across the four journeys |
| QR-002 | 1, 3 | T050, T064, T068 | Lab timings and field evidence · Mobile timing, response budgets and candidate measurements |
| QR-003 | 1, 3 | T007–T008, T017–T018, T024, T033 | Headers and privacy scans · Private routing, response headers, sitemap and diagnostics |
| QR-004 | 1–4 | T020, T022, T027–T030, T051–T052, T057–T059, T069 | Worker denials and regressions · Owner authorization, failure signals and regression gates |
| QR-005 | 1–4 | T003–T004, T012, T016, T063–T066, T076, T078 | Local and remote restore · Deletion, recovery, revisions, publication permission and cutover writes |
| QR-006 | 1–4 | T019, T063–T066, T069, T071–T074, T076, T079–T080 | Regression and operator rehearsal · Inherited behavior, privacy approval, activation, suspension and release checks |
| SC-001 | 1 | T024, T033, T073, T077, T079–T080 | Browser isolation and live mailbox · Two-client isolation and verification mailbox cohort |
| SC-002 | 2 | T035–T041, T063a/T065a, T071, T079–T080 | API projection and live mailbox · Inquiry field projection and delivery evidence for the deployed pair |
| SC-003 | 3 | T043–T047, T050, T075 | Browser journey and participant cohort · Discovery, preselection and first-time visitor cohort |
| SC-004 | 4 | T054, T062, T075 | Owner walkthrough · Owner walkthrough and independent observation of publication |
| SC-005 | 1–4 | T033, T050, T064, T067–T068 | Lab and manual accessibility · Page performance and manual accessibility verification |
| SC-006 | 3, 4 | T044, T049–T050, T063f/T065f/T076f, T070, T072 | Raw HTML, browser and policy inspection · Script-free and hydrated content, sitemap, metadata and privacy wording |

### Compound requirements

| Clause | Observable outcome | Checks |
| --- | --- | --- |
| FR-001a | Owner control | T020, T024, T027 |
| FR-001b | Verification address | T020, T027, T031 |
| FR-001c | Individual-address confirmation | T020, T024, T027 |
| FR-001d | Closing a link | T020, T024, T027 |
| FR-001e | Security key rotation | T063i, T065i, T076i |
| FR-001f | Reviewed version | T006, T020, T024, T027 |
| FR-002a | Verification before disclosure | T021, T024, T029 |
| FR-002b | Client-requested verification | T021, T022, T028 |
| FR-002c | Email history | T004, T022, T028 |
| FR-002d | One-time code | T021, T028, T029 |
| FR-002e | Remembered browser | T021, T023, T024, T033 |
| FR-002f | Forget this browser | T021, T023, T024, T074 |
| QR-005a | Client deletion | T004, T016, T066 |
| QR-005b | Recovery closes sharing | T004, T016, T066, T076l |
| QR-005c | Earlier recovery copies and retention | T004, T016, T066 |
| QR-005d | History and drafts after recovery | T004, T016, T066, T076l |
| QR-005e | Release safeguard: saves and scheduled work during a cutover | T063d, T065d, T076d |
| QR-005f | Publication permission after recovery | T004, T066, T076l |
| QR-005g | Release safeguard: interrupted work | T063d/e, T065d/e, T076d/e |
| QR-006a | Preserved 001 behavior | T004, T019, T066, T069 |
| QR-006b | Privacy policy amendment | T072 |
| QR-006c | Sharing off and activation | T073, T074, T076h |
| QR-006d | Release safeguard: promoting with sharing off | T063g, T065g, T076g |
| QR-006e | Release safeguard: turning sharing on | T063h, T065h, T076h |
| QR-006f | Release safeguard: updating an enabled release | T063j, T065j, T076j |

### Release evidence

| Task | Check | Evidence to attach | Status |
| --- | --- | --- | --- |
| T063a | Gate evaluation | Behavioral failure with controlled fixtures | Open |
| T063b | Release ownership and private-by-default configuration | Behavioral failure with controlled fixtures | Open |
| T063c | Scheduled pause and resume | Behavioral failure with controlled fixtures | Open |
| T063d | Ordinary writes, capture hold and interrupted saves | Behavioral failure with controlled fixtures | Open |
| T063e | Interrupted scheduled runs | Behavioral failure with controlled fixtures | Open |
| T063f | Description preflight | Behavioral failure with controlled fixtures | Open |
| T063g | Promoting with sharing off | Behavioral failure with controlled fixtures | Open |
| T063h | Activating sharing | Behavioral failure with controlled fixtures | Open |
| T063i | Signing-key retirement | Behavioral failure with controlled fixtures | Open |
| T063j | Updating an enabled release | Behavioral failure with controlled fixtures | Open |
| T063k | Predecessor web build | Behavioral failure with controlled fixtures | Open |
| T065a | Gate evaluation | Passing control and refusal on the implemented workflow | Open |
| T065b | Release ownership and private-by-default configuration | Passing control and refusal on the implemented workflow | Open |
| T065c | Scheduled pause and resume | Passing control and refusal on the implemented workflow | Open |
| T065d | Ordinary writes, capture hold and interrupted saves | Passing control and refusal on the implemented workflow | Open |
| T065e | Interrupted scheduled runs | Passing control and refusal on the implemented workflow | Open |
| T065f | Description preflight | Passing control and refusal on the implemented workflow | Open |
| T065g | Promoting with sharing off | Passing control and refusal on the implemented workflow | Open |
| T065h | Activating sharing | Passing control and refusal on the implemented workflow | Open |
| T065i | Signing-key retirement | Passing control and refusal on the implemented workflow | Open |
| T065j | Updating an enabled release | Passing control and refusal on the implemented workflow | Open |
| T065k | Predecessor and rollback builds | Passing control and refusal on the implemented workflow | Open |
| T076a | Gate evaluation | Rehearsal target, build IDs and observed outcome | Open |
| T076b | Release ownership | Rehearsal target, build IDs and observed outcome | Open |
| T076c | Scheduled pause and resume | Rehearsal target, build IDs and observed outcome | Open |
| T076d | Ordinary writes, capture hold and interrupted saves | Rehearsal target, build IDs and observed outcome | Open |
| T076e | Interrupted scheduled runs | Rehearsal target, build IDs and observed outcome | Open |
| T076f | Description preflight | Rehearsal target, build IDs and observed outcome | Open |
| T076g | Promoting with sharing off | Rehearsal target, build IDs and observed outcome | Open |
| T076h | Activating sharing | Rehearsal target, build IDs and observed outcome | Open |
| T076i | Signing-key retirement | Rehearsal target, build IDs and observed outcome | Open |
| T076j | Updating an enabled release | Rehearsal target, build IDs and observed outcome | Open |
| T076k | Predecessor web build | Rehearsal target, build IDs and observed outcome | Open |
| T076l | Post-0004 bookmark trial | Rehearsal target, build IDs and observed outcome | Open |

### Inherited launch gates

Status on 2026-11-26 from the [001 task list](../001-radiant-images-website/tasks.md).

| Gate | Evidence still tracked by 001 | Status |
| --- | --- | --- |
| 001 T001 | Provider capacity and hosting feasibility | Open |
| 001 T023 | Contact and live challenge behavior | Open |
| 001 T025 | Inquiry acceptance and real mailbox receipt | Open |
| 001 T057 | Owner workflows | Open |
| 001 T058 | Recovery and retention | Open |
| 001 T060 | Delivery and rollback | Open |
| 001 T061 | Accessibility, permissions and approved content | Open |
| 001 T063 | Human and operational release checks | Open |
| 001 T066 | Google review and live configuration | Open |
| 001 T067 | Owner consent, secrets and health signal | Open |

## Foundation red and green evidence

**T003 · Populated migration tests.** Ran `pnpm exec vitest run apps/api/tests/migration.test.ts --reporter=dot` on the 001 implementation. All four new cases ran against isolated local D1 and R2. The old database kept three journal entries after applying the candidate migration set, and the two fixtures with unmapped legacy values completed without a rejection. The forced-failure transaction preserved its prior rows, but the clean retry still left three journal entries. The migration file and passing results are due at T012. `pnpm --filter @radiant/api typecheck` passed for the new tests.

**T004 · Backup compatibility and questionnaire submissions (in progress).** Ran `pnpm exec vitest run apps/api/tests/operations.test.ts apps/api/tests/recovery-rehearsal.test.ts --reporter=dot` against 001. Nineteen tests passed and eight failed. The independent v1 copy restored one millisecond before day 28 and was refused at equality. Its ledger, table and column negative controls preserved the live rows and kept ingress closed. The 001 reader rejected the 21-table v2 copy at the version check before it could validate the v2 contents. In the v1 questionnaire case, the app accepted the original submission after capture. After restore and retry, the owner saw a pending invitation with no answers or submission time, and the old link accepted a second submission (201). The surviving pending control kept its expiry and the deleted client stayed absent. T016 owns the passing recovery behavior.

**T006 · Two-origin owner pricing (in progress).** Ran `pnpm exec vitest run apps/api/tests/middleware.test.ts apps/api/tests/pricing.test.ts --reporter=dot` against 001. Nine tests passed and three failed. The API permitted the configured web origin and withheld permission from the unrelated origin. The pricing preflight omitted `If-Match`, the owner response omitted `ETag` from exposed headers, and two concurrent writes with the same tag both returned 200. The existing pointer-failure rollback control passed.

Ran the two “owner browser” cases in `e2e/pricing.spec.ts` on desktop Chromium in the disposable checkout, with traces, screenshots and video off. Sign-in crossed the two loopback origins. Chromium saw the test response's strong tag on the wire, but page JavaScript read null. The separate pricing-edit case stopped at the missing tag on the actual pricing GET. The conditional save and stale retry remain to be verified at T015. Repository type checking passed.

At this checkpoint the full `pnpm test --reporter=dot` run reported 468 passing tests and 15 expected failures across 71 files. The failures are the four migration, eight recovery and three pricing/CORS cases above. Formatting, lint, type checking, the web build, the API dry-run build and the repository privacy check passed. The T035 and T079 cases remain scheduled with their components.
