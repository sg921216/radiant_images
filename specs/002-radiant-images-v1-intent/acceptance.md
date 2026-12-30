# Radiant Images V1 acceptance evidence

### T061 · Hero photograph preview

December 30 UTC, December 29 Eastern. Rebekah’s rehearsal prompted a request to see the selected photograph before saving. `pnpm exec vitest run apps/web/tests/site-editors.test.tsx -t "Home previews"` initially failed to find the current photograph. After two local Worker startup errors, the desktop `e2e/site-content.spec.ts -g "Home and footer"` check reproduced the missing preview on the old editor. The [updated editor](../../apps/web/app/routes/admin/site.tsx) uses the selected gallery card, the decorative Home artwork when cleared, and an unavailable message on image failure.

The six site-editor tests and all 133 web tests passed. The same browser exercise passed in installed Chrome on both desktop and emulated mobile profiles, with zero retries. It checked selection and clearing against the unchanged visitor page before each save, then verified publication. The local test used the workspace drive alias for the Windows bundler. After Chrome exited, the two synthetic Worker processes per run required manual teardown. Lint and web and tooling type checks passed. This local change has not been deployed to the T075 pair.

### T075 inquiry diagnostics

December 30, 2026 UTC. A separate automated Chrome exercise on the [private Checkpoint B pair](#t075-private-deployment) reproduced both messages with fresh fictional details. Entry and exit versions matched. No participant started and no original inquiry was replayed. The launcher's existing setup check passed but does not exercise inquiry submission.

1. **Verification.** The first press reached the API and returned HTTP 400 with `captcha_invalid` before mail dispatch. The archived Contact page uses a Turnstile test sitekey. [Cloudflare's testing guide](https://developers.cloudflare.com/turnstile/troubleshooting/testing/#validation-response) documents that a successful test response reports `example.com` and omits the action. The [verifier](../../apps/api/src/services/turnstile.ts) requires the configured hostname (`127.0.0.1` here) and action `inquiry`. Even a successful test response cannot satisfy both checks. The remote secret and raw provider response were not inspected.
2. **Second press after rejection.** The [launcher](../../scripts/private-browser/open-participant.ts) closed its first listener. The next [subscription](../../scripts/private-browser/participant.ts) failed before the second API call. The gateway returned an empty HTTP 502 and the [form](../../apps/web/app/components/forms/InquiryForm.tsx) displayed **Check before sending again**. The browser made two form requests and the API received one. A separate no-send check found the receiver unavailable 3, 15 and 45 seconds after closing it locally, then available at 63 seconds. This matches the [synthetic mailbox](../../scripts/private-browser/mailbox.ts) one-minute timeout.
3. **Evidence limits.** The private database showed zero `inquiry.send` audit events for the day before and after the diagnostic. There is no per-request trace for Desktop 1. Retain the observed failure and unknown receipt. The 46 tests in the inquiry API, inquiry form and participant suites passed locally. They did not establish hosted submission readiness.

Before resuming, verify a separate synthetic first-press acceptance and an immediate retry after a definite verification rejection. Confirm one synthetic receipt per accepted inquiry, unchanged production verification, and no automatic retries on uncertain results. Recheck and record any changed deployment pair separately before using it for participant evidence.

### T075 local inquiry check

December 30, 2026 UTC. The initial tests found no simulated verification setting or explicit receiver release. After correcting the local harness request format, the first synthetic inquiry returned 502 instead of 202. The [private rehearsal API](../../scripts/private-browser/rehearsal-api.ts) now simulates the provider only for the exact test widget token on the isolated, sharing-enabled loopback candidate. The normal hostname and action checks still run. The [tester](../../scripts/private-browser/fixture-runner.ts) releases an unused subscription by ID. A delayed release cannot detach its replacement. The gateway reports a definite failure if it cannot attach a receiver before dispatch and preserves uncertainty after a lost API response.

The [repeatable local check](../../scripts/private-browser/participant-local.ts) used the archived Contact page in Chrome and disposable Workers with a new local database. The first local browser setup missed static assets until the harness routed them to the asset binding. The completed check observed HTTP 202 on first press, a deliberate HTTP 400 verification rejection in a fresh browser context, explicit mailbox release and an immediate HTTP 202 on correction. Both accepted inquiries displayed the thank-you heading and matched separate synthetic receipts. The database recorded exactly two successful sends. All 72 tests across the participant, private browser, rehearsal bindings, inquiry API and inquiry form suites passed. TypeScript and focused lint passed.

**Studio confirmation, December 30, 2026.** The facilitator independently ran `local-check` and reported that the Checkpoint B modules, all 71 assets and the isolated fixture identity matched. First submission and immediate retry passed with two synthetic receipts. No hosted session started. The visitor totals are unchanged.

The hosted check against the December 15 pair stopped at mailbox release support before any inquiry or human session. No hosted deployment changed. T075 remains open pending the [hosted checks](participant-check.md#before-resuming-hosted-sessions) and human evidence. The local exercise adds zero starters.

### T075 December 30 private refresh

December 30, 2026 UTC. The operator authorized updating only the private rehearsal. The [launcher](../../scripts/private-browser/open-participant.ts) retains the original archive checks and pins the three new module digests and all four serving versions. The December 15 web version and its 71 assets were retained. The API, mailbox and tester were built from the working tree based on `8fdafd2` with the rehearsal fixes. Wrangler 4.162.0 staged the modules without rebundling. Existing bindings and runtime settings matched before activation, with only the simulated verification setting added to the rehearsal API. All three changes were activated at 100% on the isolated private candidate. No production deployment or live delivery was involved.

| Private Worker | Serving version | SHA-256 of archived module used for upload |
| --- | --- | --- |
| Web, unchanged | `24c755cd-bd77-4a16-9d63-4933bb4edc0e` | `1291275e05338e32a5fbb0c17ee2eef35e6db4a1b3cabd88ddb66ae5d706e6ee` |
| API | `be9672d6-2c82-488b-9c7b-d404bbbd2f3a` | `d94b70098011f084798cb130b83fe2a0dd4df1752d7ce5910f16afdc1e71dfe5` |
| Mailbox | `19a9bd84-cafb-44c0-b6b5-bb7ab07217a9` | `cf68bf8b027c59b711fd1c99b5134ac61a6a6ff673fb8025d99e3b2534734b7a` |
| Tester | `61ababbe-64c9-4e9b-86a5-cf791df74846` | `87a759f4364964b633eef47ce4cce484791994c6c6afed06506d35cd10ed779d` |

**Hosted owner smoke, 19:05 UTC.** Schema 0004 and anonymous owner denial were checked. In Chrome 159 a synthetic service area edit appeared in the separate signed-out Home window after 23.109 seconds. Restoration took 25.044 seconds. The reopened editor and database matched the original, the marker disappeared and sign-out returned HTTP 204. This was automated, separate from the unassisted owner exercise.

**Local desktop repeat.** Chrome followed Home → Family → Contact, checked Connecticut and entered a fictional four-person outdoor weekend inquiry. First submission and a separate deliberate verification rejection with immediate recovery passed. Two synthetic receipts were observed in disposable local storage. Desktop 1 remains recorded on the earlier pair. No new visitor was counted.

**Facilitator repeat, local desktop.** In a separate local practice session, the facilitator confirmed the Family page and service area, completed the form and observed “Thank you for getting in touch” and the delivery acceptance message. The local launcher observed a synthetic receipt. The practice server shut down and its disposable database was removed. This was guided practice, separate from the original first-time visitor result.

**Hosted submission check, 19:09 UTC.** The [browser check](../../scripts/private-browser/participant-browser.ts) passed on the refreshed private deployment. It checked first-press HTTP 202 and visible acceptance, followed by a new fictional inquiry with a deliberate HTTP 400 verification rejection, immediate successful correction and a second visible acceptance. Both accepted requests matched synthetic receipts. The private audit showed exactly two successful inquiry sends in that minute. The web, API, tester and mailbox versions matched before and after the check. All 61 directly served static files matched their archived bytes within the 71-file web inventory. The 72 focused tests passed locally. These are automated checks with zero human starters and no live-mail evidence.

### T075 · Facilitated session setup

December 29, 2026 UTC. The tester reported “Hosted pair and fixture checks passed. No human session started.” from `pnpm exec tsx scripts/private-browser/open-participant.ts check` on the studio workstation. The [launcher](../../scripts/private-browser/open-participant.ts) checks both [recorded versions](#t075-private-deployment) at 100%, the archived modules and 71-file inventory, schema 0004, the fictional client and synthetic addresses, 38 gallery rows, anonymous owner denial, Home, the public API and the rehearsal clock. Wrangler on the agent side could not refresh its login. The earlier edit and restore timings belong to the automated smoke.

The tester then reported Ready with the Owner dashboard and a separate signed-out Home window visible. This establishes setup only. No first-time visitor was counted.

**SC-004, private sharing, first attempt (December 29 UTC).** The tester reported that Rebekah shared the synthetic session and revoked the link with guidance. The separate client window opened. The tester requested a retry before confirming client access and denial. Keep this attempt as assisted practice. A separate unassisted owner walkthrough is still required.

**SC-004, private sharing retry (December 30 UTC, December 29 Eastern).** On the fresh share the tester saw the synthetic client’s first name and session type. After Rebekah revoked the link and the tester reloaded the same client window it displayed “This page is not available.” The details were gone. This confirms the observed access change. The retry followed guidance and does not establish independent completion. No public edit timing or first-time visitor is counted here.

**SC-004, testimonials (December 30 UTC, December 29 Eastern).** After receiving the [detailed practice steps](participant-check.md#guided-practice-for-testimonials), the tester confirmed all three changes on signed-out Home. From each **Save testimonials** click, initial publication took about 8 seconds, reversed order took about 8 seconds and restoration took about 8 seconds. These are three tester estimates. All met the 60-second visibility target in this guided exercise. The fictional examples do not establish permission for public testimonials.

**SC-004, Home (December 30, 2026 UTC).** After restarting the private owner session, the tester confirmed Ready with both windows open. Rebekah followed the [guided steps](participant-check.md#guided-practice-for-the-remaining-public-edits). On H1 the new portrait, introduction and service area appeared together on signed-out Home 18.77 seconds after one save, within the 60-second target. On H2 Admin rejected a blank service area. The tester confirmed that all three H1 values remained visible. The tester timed the H3 correction at 8.2 seconds and the H4 restoration of all three values at 22.45 seconds. Both were within 60 seconds. Only the area changed on correction. All three original values matched in the reopened editor and on Home after restoration.

**SC-004, social links (December 30, 2026 UTC).** The tester confirmed an empty profile list and no social links in the footer. In guided practice, Studio sample appeared on signed-out Home after 12.71 seconds. The tester confirmed the hover address matched the fictional destination. The tester reported removal in about 23.19 seconds. Both changes met the 60-second target. The tester confirmed that the original footer returned and the reopened editor showed zero profiles.

**SC-004, Home description (December 30, 2026 UTC).** During guided practice, the tester observed the full sample sentence in the signed-out Home description metadata after 19.37 seconds. Restoration took 3.18 seconds. The tester confirmed that the Home metadata and reopened editor matched their respective starting values.

**SC-004, categories (December 30, 2026 UTC).** The tester confirmed Studio Mini was absent from the starting Portfolio filters and Contact session types. In guided practice, the new category appeared in the Portfolio filters after 5.3 seconds and in Contact after 5.3 seconds. After removal, the Portfolio filter disappeared after 11.3 seconds and the Contact choice after about 23.1 seconds. All four observations fell within 60 seconds. The tester confirmed that both visitor lists and the reopened Admin list matched their originals.

**SC-004, guided session close (December 30, 2026 UTC).** The tester confirmed the fictional client remained private, the launcher reported matching versions, and the rehearsal windows closed without warnings. All timed guided public edits and restorations appeared within 60 seconds. The guided walkthrough is complete. An unassisted SC-004 run and the separate SC-003 cohort are still required.

**Local automation only.** For the [worksheet](participant-check.md) launcher, `pnpm exec vitest run scripts/tests/participant.test.ts` initially failed three assertions. A mismatched deployment was accepted, the owner gateway forwarded a visitor submission and no synthetic receiver opened. The three passed after restricting the deployment, writes and receiver. All 23 cases across this file, `private-browser.test.ts` and `rehearsal-bindings.test.ts` passed using the workspace drive alias for esbuild. An isolated Chrome check used the archived modules, local static files and fictional records. It opened Home and Admin, verified one synthetic summary, observed denial after revocation, opened the site editor and signed out. No human scores or live deliveries were inferred.

**Retry support, December 30 UTC.** `pnpm exec vitest run scripts/tests/participant.test.ts -t "replacement share"` reproduced the launcher ignoring a new share when the previous client window was still open. Matching the exact private origin and new link fixed the case. The three targeted suites passed all 24 tests. A second local browser run stopped at the occupied API port during the hosted exercise. A separate disposable Chrome run on dynamically assigned test ports then verified two successive share, access and revoke cycles. The original link remained unavailable throughout the second share. The rehearsal Workers were unchanged. Focused formatting and lint, tool type checks and the repository privacy scan passed.

**T070 and T072.** The tester retained the existing copy and sample-photo approval only. Final business and social details, testimonial permissions, individual photo permissions and applicable guardian consent remain outstanding. All [five Pixieset results](#owner-confirmation-and-participant-evidence) remain unverified. Keep the [Google reply](../../002-brief.md#follow-up-for-rebekah) unsent until the studio is ready. No notification or confirmation was reported.

## December 29 private readiness checks

Working tree based on `35f5acda54c0cb3930d44d1dbca2a85476c51c2f`. Dates below are UTC. Cloudflare access was read-only. No deployment, trial registration, sharing change, live mail or Google notification occurred.

### T075 and T076 · Hosted inventory

At 00:59–01:05 the private Checkpoint B Workers each served one version at 100%. SHA-256 of each downloaded module matched the local [December 15 archive](#t075-private-deployment). The web service binding selected the API below. Neither Worker had a zone route, custom domain, workers.dev endpoint, preview URL or schedule.

| Worker | Active version | SHA-256 of module bytes |
| --- | --- | --- |
| `radiant-images-web-rehearsal` | `24c755cd-bd77-4a16-9d63-4933bb4edc0e` | `1291275e05338e32a5fbb0c17ee2eef35e6db4a1b3cabd88ddb66ae5d706e6ee` |
| `ri-private-candidate-qa1127-api` | `1a831f1e-14d1-4184-b8ce-25f9aaa363ca` | `b1bb5746668b94a0a758830b40c809b91d7eaaf922edd8590cb202950cad1c88` |

The serving API had sharing enabled and the run’s synthetic mailbox. D1 and both R2 buckets were separate from production and the live-mail trial. D1 reported migrations 0001–0004 and 38 gallery rows in order, Family 0–17, Maternity 18–28 and Newborn 29–37. This read did not repeat static asset downloads or the [owner edit and restoration](#t075-private-deployment). Preserve the pair pending the unassisted checks.

The apex served branding. Both app and API custom domains pointed to the Access-protected trial tester, not the participant application. No zone Worker routes or `ri-cutover-rehearsal-*` Workers, D1 databases or R2 buckets were present. The Workers audit query from November 12 00:00 through December 29 00:59 returned 2,124 events in three pages. Three successful domain updates on December 3 linked the trial operator at 05:51:52 and the tester to the app and API at 13:48:44 and 13:48:52. These records do not establish complete historical service or legacy cache clearance. The [exposure gap](#build-exposure-inventory), hosted cutover and both rollback paths remain open.

### T070, T072 and T075 · People and approvals

The requester identified themselves as the tester and said the studio plans to notify Google when ready. No notification date, review decision or new live roster was supplied. No human result was inferred. The [next cohort](participant-check.md) is predeclared as five mobile and five desktop first-time visitors. Require at least nine unaided first submissions from ten starters. Record the device totals separately from Rebekah’s unassisted walkthrough and the earlier automated smoke. T074 waits for T075.

The [prior copy and sample-photo approval](#owner-confirmation-and-participant-evidence) stands. Per-photo permissions, applicable guardian consent, testimonial permission and final shipped business and social details still need documented review. Pixieset passwords, download controls, favorites, gallery expiry and exclusion from search indexing remain individually unverified. The ten [001 tasks](../001-radiant-images-website/tasks.md) still open are T001, T023, T025, T057, T058, T060, T061, T063, T066 and T067.

### T071 and T073 · Delivery evidence

At 01:00 the script settings and the active trial version disagreed. The settings reported sending enabled. The [deployment used for handoff](#t071--fresh-inquiry-cohort-december-15) still served API version `7ea725ba-80e9-40e4-82f8-f0170ca54969` at 100%, and that version’s own bindings showed `TRIAL_LIVE_SENDING=disabled`. The private configuration at 01:01:16 had no active owner, hold, enabled run or pending edits. The production recovery signal dated December 28 03:00:06.439 showed Gmail verified with zero inquiry, authentication or image failures. This signal does not establish delivery.

The sealed December 15 result for `ri-45d6553346fb` still has ten distinct requests, ten matching receipts within five minutes and a final off state. Delivery took 5.691–7.961 seconds. All three manifests differ from the [current offline package](#t065k--offline-packages). Keep the historical T071 result closed and use a fresh approved roster for the final package. There were zero new live starts.

The [peak traffic fixture](evidence/t068-traffic-38-20261217.json) models 1,000 verification messages plus 20 inquiries. Add owner and ordinary mailbox use to get the required daily capacity. The local sender uses a Gmail address. If the connected account has the [personal Gmail limit](https://support.google.com/mail/answer/22839), the 500-message reference leaves a shortfall of **520 messages plus all other mail** at peak. Account class and routine mail volume need confirmation. Do not activate sharing until the applicable allowance covers the workload.

### T068 · Private studio benchmark

Installed Chrome 159.0.8154.112, Playwright 1.65.1, Node 24.14.0, pnpm 12.18.0. The pinned browser cache was inaccessible and downloads were blocked. Used a local Chrome channel override, workspace-local temporary directory and short drive alias for the Windows bundler. Ran `e2e/performance.spec.ts` on `chromium-desktop` with `CI=true`, `RI_GET_PROFILE=release`, `RI_STUDIO_BENCHMARK=1`, one worker and zero retries. The [sanitized record](evidence/t068-studio-38-20261229.json) includes every available timing and the complete inventory. Studio photos remained local. No mobile or desktop field percentiles were available.

| Measurement | Observed result |
| --- | --- |
| Five cold visits on each of ten routes | Portfolio median 2,917.80 ms, verified session 2,218.56 ms. All ten medians passed. The slowest Portfolio visit took 3,195.55 ms. |
| Maximum transfer and layout metrics | 209,305 JS bytes, 195,474 above-fold image bytes, 2,496 ms lab LCP and 0.01048 CLS rounded up. |
| 24 GETs and three session operations, 10 warm-ups and 100 samples at concurrency five | Highest GET p95 was 392.58 ms on `/admin/pages/family`. Session view, verify and forget p95 were 55.12, 67.05 and 51.52 ms. |
| First mobile inquiry run | Failed with “Sending your inquiry” still visible at the five-second assertion timeout. The original test aborted without its attachment. The attempt number and earlier timings were unavailable. The one-failure stop skipped the code test. |
| Separate run after correcting the report | All 20 fresh inquiries reached visible acceptance in 880.92–1,401.87 ms. Code requests with a 200 ms synthetic provider delay had 503.41 ms measured p95 and an 823.57 ms maximum across 10 warm-ups and 100 samples. |

The first failure and the [earlier matrix failure](#t068-and-t069--browser-results) stand. No causal explanation was established. The deployed participant pair cannot supply the final release CPU cohort. Its runtime reported standard usage with no explicit CPU ceiling. Subscription lookup returned HTTP 403 for missing Billing Read. No paid plan was assumed.

Cloudflare D1 account analytics for December 22–28 in two contiguous queries reported zero rows written on each complete UTC day and 2,969–2,989 reads per day, with average sample interval 1. This is a possible low-load window before launch. With the [previous recovery peak](#t068--d1-restore-scheduling) of 95,275 writes, at most 4,725 other writes fit under the 100,000 reference. The projected 34,669 daily application writes would exceed it by 29,944. Verify the selected day and account allowance with Rebekah before a hosted restore.

### Local regression checks

- `pnpm exec vitest run scripts/tests/rehearsal-bindings.test.ts scripts/tests/private-trial-config.test.ts scripts/tests/live-mail-trial.test.ts apps/api/tests/live-mail-trial-storage.test.ts apps/api/tests/live-mail-trial-target.test.ts` first failed seven cases. Synthetic configurations accepted a production database, trial setup accepted reserved resources, the participant flag was missing and the cutover coordinator counted zero writes during a held save. The trial also opened without notification and could send after confirmation was withdrawn. The corrected configuration rejects these resource collisions, exposes the intended mode, counts one held write then zero and delivers through the synthetic mailbox. The protected gateway now refuses missing notification before acquiring ownership.
- The initial controlled `review confirmation is lost` recovery test returned active. After the fix, recovery and finish both restored off, released the hold and exported zero passes. All 49 runner tests passed. Deploy the updated operator before a new trial.
- In a disposable two-attempt copy of the inquiry test the controlled provider rejected attempt one. Previously this aborted the run with no latency report. The [updated test](../../e2e/performance.spec.ts) kept the expected failure, recorded 5,062.05 ms waiting on the unconfirmed first attempt and measured 885.77 ms to acceptance on the second. The separate healthy run used `-g "twenty independent|code requests meet"`. Both control reports and both studio runs passed the artifact scan.
- Rebuilding with the CI fixture reproduced the [offline ZIP](#t065k--offline-packages) and all component digests. Six Wrangler `versions upload --no-bundle --dry-run` checks preserved the archived module bytes for the dormant mail trial and both candidate modes. These checks used local files and made no hosted changes.

- `pnpm test` passed 1,231 cases in 98 files and skipped the opt-in diagnostic. After the additional recovery checks, the final eight-file run passed 108 cases, including the pinned package in both modes. The first supplied-ZIP invocation omitted two public fixture values. Repeating it with all four [CI settings](../../.github/actions/qualify-predecessor/action.yml) passed. The local Workers test plugin warned that static entry-point analysis could not traverse a Windows parent directory.
- Lint, types, production build and repository privacy scan passed. `pnpm check` stopped when Prettier traversed an unreadable ignored Wrangler dependency directory. Explicit Prettier checks on Git’s existing tracked and nonignored files passed. The npm advisory request was denied by the shell network policy. The hosted Quality run, complete browser matrix, representative screen reader and physical devices remain unverified for this revision.

## December 29 opening and recovery checks

Local working tree from `35f5acda54c0cb3930d44d1dbca2a85476c51c2f`, December 28 Eastern into December 29 UTC. Node 24.14.0 and pnpm 12.18.0. All writes used local synthetic data. No deployment, mail, billing or traffic change.

### T065a · Trial versions and visible portraits

- `pnpm exec vitest run scripts/tests/release-config.test.ts -t "T073 requires both trial"` first accepted eight invalid records. The [candidate check](../../scripts/release-artifacts.ts) now validates both trial runtime identifiers for enabled service. The test passed with distinct trial versions and with no T073 record for sharing off.
- `pnpm exec vitest run scripts/tests/release-gate.test.ts -t "predecessor opening checks|V1 opening checks"` failed three cases. An approved ID could still refer to a different photo, origin or size. V1 also accepted an unapproved hero. All three passed after [publication verification](../../scripts/release-publication.ts) matched each URL to the API origin, ID and variant, and checked the hero against the same approval list.

### T065b and T076l · Recovery before releasing ownership

With `pnpm exec vitest run apps/api/tests/release-promotion.test.ts apps/api/tests/scheduled-dispatch.test.ts -t "failed images|installation runner recovers"`, V1 and both predecessor installations finished despite the simulated derivative failure. The three tests then passed with [the image check](quickstart.md#external-derivative-checks) inside the external verification step. A failure re-blocked the hosts, paused work and kept the release claim. Production omits this synthetic check.

`pnpm exec vitest run scripts/tests/recovery-images.test.ts` initially failed on four cases. A generic gateway 404, wrong cache policy, cold repeat and partial warm record could pass. Adding this file to the runner command above and adding `different serving origin` to its filter exposed four more failures when the runner omitted the origin or the helper accepted a different one. All four passed after binding the check to the actual origin. All ten helper cases passed, including competing readers, a lost reply, stale content and attempts to reuse a result.

`pnpm exec vitest run apps/api/tests/scheduled-dispatch.test.ts -t "private pause capture and rollback"` passed six cases. The backup and bookmark exercises used local D1, R2 and the Worker cache. The test adapter reported a hit only when the cache returned an entry. Each exercise read all six synthetic variants twice before withdrawal, then observed three application 404s and three exact WebP 200s with the required 20-second policy. T076l needs separate ordinary DNS observations on both isolated rehearsal targets after real restores.

### T065k and T069 · Local qualification

The two offline packages matched [the December 28 ZIP and component hashes](#t065k--offline-packages). Both V1 modes, 49 selected legacy write tests, 43 packaged 001 tests and four packaged browser cases passed. The participant and live-mail evidence for older packages cannot qualify these builds. Protected upload inputs and provider version IDs remain outstanding.

`pnpm check` passed with 1,227 tests in 98 files. The skipped opt-in diagnostic passed separately with `RI_VERIFY_DIAGNOSTIC=1`. The two-stack isolation test passed. Dependency checks reported one low finding in production and two low findings in total. The secret scan passed.

I inspected 15 pages from five Chromium desktop PDFs covering print, download, revised print and download, and download without a stored ID. The baseline was $250. Only Family changed to $350.50 in the revision. The separate ID-free case showed $264.50. The revision footers agreed across print and download and no text was clipped. The short synthetic copy left substantial white space. Physical device, screen reader and final content review remain outstanding.

### T068 and T069 · Browser results

The local release matrix used `CI=true`, `RI_GET_PROFILE=release` and `pnpm e2e --workers=3` with Playwright 1.65.1, Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2. Other local checks ran on the same machine. **The matrix failed** with 605 passes, 33 skips, one failure and one flaky case. `pnpm security:artifacts` cleared all 37 files.

The [timing record](evidence/t068-matrix-38-20261229.json) includes the 24 GET operations, three session operations, 20 inquiries, 50 cold visits and every synthetic code-request measurement. With 38 photos and 200 clients the slowest GET p95 was 212.66 ms for `/admin/gallery`. Session view, verify and forget p95 were 122.48, 89.81 and 76.20 ms. All 20 mobile inquiries reached visible acceptance in 928.06–3,484.27 ms.

Median mobile usability was 2,359.57 ms for Portfolio and 2,315.52 ms for the verified session. The largest transfers were 210,295 JS bytes and 65,404 visible image bytes. Peak lab LCP was 2,008 ms and peak CLS was 0.01048 rounded up. These visits do not provide field percentiles.

Each code trial used a 200 ms synthetic provider delay, five concurrent requests, ten warm-ups and 100 measured requests. The four-second limit applies to every request including warm-ups.

| Local run | Measured p95 | Maximum | At or over four seconds |
| --- | ---: | ---: | ---: |
| Release matrix | 4,360.35 ms | 6,445.01 ms | 6 |
| One diagnostic retry | 2,540.53 ms | 5,485.62 ms | 4 |
| Isolated single worker | 514.01 ms | 829.53 ms | 0 |

After other suites finished, `pnpm exec playwright test e2e/performance.spec.ts -g "code requests meet" --project=chromium-desktop --workers=1 --retries=0` passed with a clean scan. The timing difference alone cannot establish a cause. The full matrix result stands and T068 and T069 remain open.

WebKit desktop found an empty first name after restoring Contact in the independent-window case. Its one diagnostic retry passed. The [test](../../e2e/portfolio.spec.ts) now foregrounds Contact before entry and checks the draft immediately, while the expired form is hidden, and again after the form returns. `pnpm exec playwright test e2e/portfolio.spec.ts -g "independent Home" --repeat-each=3 --workers=3 --retries=0` passed all 15 cases across the five profiles. The separate artifact scan passed. The cause of the first failure remains unconfirmed. No application code or timing threshold changed.

The separate Chromium smoke run passed all 24 desktop and mobile cases, including sender evidence, with one worker and no retries. Reproduce with `pnpm e2e:smoke --retries=0`. The smoke artifact scan passed. The isolated timing, draft and smoke checks used separate output folders to preserve the original failures.

### Outstanding release conditions

Read-only checks around 00:28 UTC found the apex on `radiant-images-branding`, both app and API custom domains on `ri-t071-tester`, and no zone Worker routes or Workers matching `ri-cutover-rehearsal-*`. The private web version `24c755cd-bd77-4a16-9d63-4933bb4edc0e` pointed to the private API version `1a831f1e-14d1-4184-b8ce-25f9aaa363ca` with sharing enabled and a synthetic mailbox. Neither had a public route, custom domain, workers.dev or preview URL. These December 16 deployments cannot establish the current candidate's CPU, participant results or final sharing-off behavior.

The [published policy](https://radiantimagesct.com/privacy) returned 200 at 00:29 UTC with the expected Gmail sentence and December 2 date. T072 still needs confirmation of the Google review step before T073. No hosted Quality run appeared for this base revision. The repository listed only the branding and live-mail environments.

With both checked-in task lists, `releaseGate` refused both promotion modes and activation, and `boundedReleaseGate` refused the predecessor at 001 T001. `checkedExposure` reported missing reviewed serving history for the app origin. The local runs do not establish that history, sole public service, hosted CPU or cost approval, photo permissions, Pixieset checks, participant outcomes or a protected cutover.

## December 28 release checks

Local working tree based on `c1725c35cc367cb9913caca3b9629c31372f30d2`, Node 24.14.0 and pnpm 12.18.0. All cases used isolated data and synthetic providers. No live mail, public traffic change or deployment took place.

### T065a · Public builds and open tabs

Run `pnpm exec vitest run scripts/tests/release-config.test.ts -t "prepared configs"`. In each sharing mode the preflight should refuse a claim of no public portraits or an empty permission review for an unknown build when a legacy portrait response was possible. The first run missed all eight refusals. The fixture covers a response at first public service and one twelve hours after the web build changed, before legacy cache clearance.

The same test passed after [the inventory check](../../scripts/release-exposure.ts) began comparing the last legacy portrait response with every public interval’s start. A complete review passed in both modes. A response preceding the build’s first service did not disqualify it. The tests compare the supplied record with independently supplied history. They cannot reconstruct the missing production interval.

### T065b · Interrupted recovery

Run `pnpm exec vitest run scripts/tests/release-gate.test.ts -t "restarted recovery"`. With an already-open restored pair and matching external versions, the old runner unexpectedly accepted final success without stored clearance. The [release owner](../../scripts/release-owner.ts) now checks the proof at opening and again at completion, using the recorded opening time as the final cutoff. The repeat refused missing and undated proof, a different pause, a missing derivative, proof dated after opening and an unelapsed expiry. Each refusal preserved the original claim and blocked a competitor. The original owner could re-block, capture and reopen with fresh evidence, then hand off successfully.

The combined filter `-t "restarted recovery|restored target keeps|V1 production transition and recovery"` on the release gate and release config files passed eight cases. T076l still needs the six warmed external URLs after each real rehearsal restore.

### T065k · Offline packages

Built fresh ZIPs through `scripts/package-predecessor.ts` and `scripts/package-application.ts` with the [CI fixture settings](../../.github/actions/qualify-predecessor/action.yml). Each ZIP matched an independent SHA-256 read before verification. The V1 delivery digest equalled the API digest.

| Offline fixture | V1 SHA-256 | Bounded 001 SHA-256 |
| --- | --- | --- |
| ZIP | `34ba30a745d18c3e30e334505d9cb40ef0dcb1808483d23db5862911e8b4766b` | `f8170d9e3a101304f4b154fc98507d4a7549cdb343374bdb65b50aae092015fd` |
| API | `f8e2ab32694c1f931c4e2c2b3d7747c50e04efd3887a7c093dd381e91f11d7d1` | `075b929cf1e6856b995702725a134a69370697d0555f0a3087184151279720af` |
| Web | `bfd0f107c4ac085943e739b2bd6a6fe9a05de82a88721239983a8c6fcdeb3285` | `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` |
| Assets | `f1a436b46410f7f5a8714cde2bbfe146711e5411d61877fa41249e0d485b9116` | `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` |

The [offline checks](./quickstart.md#protected-release-preparation) passed both V1 modes, 49 selected legacy write cases, 43 selected packaged 001 cases and all four packaged browser cases in installed Chrome. The latter covered portrait withdrawal on Home and the service pages and Contact recovery after accepted, rejected and uncertain delivery.

### T067 and T069 · Local quality checks

`pnpm lint`, `pnpm typecheck` and `pnpm build` passed. The first `pnpm test` passed 1,212 tests and hit two esbuild path errors. After mapping the workspace to a short drive path and using equivalent paths for esbuild in the local harness, 1,214 tests passed across 97 files. The Worker pool still warned that it could not statically resolve the API entry point. The one opt-in diagnostic skipped by the suite passed separately.

With `CI=true` and `RI_GET_PROFILE=release`, the [browser checks](./quickstart.md#search-accessibility-and-performance-checks) used installed Chrome 159.0.8154.112, one worker and no retries except the deliberate diagnostic retry. The browser cache was inaccessible and downloads were blocked. Temporary configuration selected the installed browser. The harness stopped only its own child processes during teardown where Windows denied `taskkill`.

| Local browser checks | Result |
| --- | --- |
| Desktop and emulated mobile smoke, including sender evidence | 24 passed |
| Accessibility, security and reduced-motion reflow at 320, 768 and 1,280 px across both profiles | 14 passed |
| Desktop 001 upgrades, open editors, gallery expiry, Contact drafts and pending delivery | 8 passed |
| Standalone two-stack isolation | 1 passed |
| Diagnostic with `RI_VERIFY_DIAGNOSTIC=1` and local Chrome overrides | The inner test failed twice as intended. The failed step was readable in the trace, the screenshot was masked and the artifact scan passed. |

The local report scans found no blocked artifacts. `pnpm security:secrets` checked 739 files and blocked none. `pnpm format:check` could not enumerate an ignored recovery directory. Prettier checked the 913 existing tracked paths in batches with the repository exclusions and found no formatting errors. The npm advisory endpoint was unreachable, so `pnpm security:dependencies` is unresolved. T067 and T069 still require the device and screen-reader review, print and PDF inspection, hosted diagnostic and full browser matrix.

A separate `pnpm exec vitest run scripts/tests/release-gate.test.ts scripts/tests/release-config.test.ts` passed 64 of 65 cases. The sharing-off delivery check for a lost edge reply exceeded its five-second timeout. The unchanged repeat passed all 65, and the isolated case passed in 57 ms. The cause of the timeout remains unknown.

### T068 · Synthetic release profile

All seven cases in `e2e/performance.spec.ts` passed under the [release profile](./quickstart.md#search-accessibility-and-performance-checks) in the desktop Chrome project. The run crossed midnight UTC on December 28–29. Other local browser suites ran on the same machine during part of the benchmark. The [operation list and samples](./evidence/t068-release-38-20261228.json) use 38 synthetic photographs, 200 synthetic clients, a 200 ms CAPTCHA adapter and simulated delivery. The report scan found no blocked artifacts. Recomputing the medians and nearest-rank p95 values from the report confirmed the following results.

| Measurement | Result |
| --- | --- |
| Five cold mobile visits per route | All ten medians met the 3,000 ms budget. Portfolio reached usability in 2,404.15 ms and the verified session in 2,296.22 ms. |
| Maximum across 50 visits | 209,478 bytes of JavaScript, 65,404 bytes of visible images, 2,016 ms LCP and 0.0105 CLS |
| 24 GETs, 10 warm-ups then 100 measurements each at concurrency five | The highest p95 was 380.54 ms for `/admin/checklist`. |
| Independent session operations with the same sampling | View p95 was 130.09 ms, verify 131.80 ms and forget 76.82 ms. |
| 20 independent inquiries from Submit to visible acceptance | 900.55–929.83 ms |
| Code requests with 200 ms provider delay | 843.17 ms p95 and 2,064.78 ms maximum including all ten warm-ups |

Mobile and desktop field data are insufficient for p75 LCP, INP or CLS. The current candidate still needs the private 38-photo renderer measurements, a verified account plan and usage comparison for both traffic scenarios, including recovery storage and delayed cleanup. The [earlier studio measurements](#december-17-benchmark-and-release-checks) apply to their recorded build.

### Release status

Using the actual task lists, the two promotion modes, activation and bounded publication all stopped at 001 T001. The exposure check independently refused the missing reviewed serving history. The [ten inherited items](#inherited-launch-gates) and ten V1 release tasks remain open. The offline API changes require candidate-specific delivery and package evidence, including a new T071 trial for the intended build. T075 still precedes the private candidate switch for T074.

## December 17 benchmark and release checks

The owner selected the existing 38 photographs for T068 on December 17, 2026. They are the same 18 Family, 11 Maternity and 9 Newborn photographs used at [T050](#t050--predeclared-portfolio-cpu-measurements-december-2), in that order. The earlier [60-photo timings](./evidence/t068-release-20261217.json) and [traffic measurements](./evidence/t068-traffic-20261216.json) remain historical comparisons. QR-004 still permits 60 published images. The new runs used the working tree based on `04b6fa9fde42ed2ebe696a8d16d95e23ea37d893`.

### T068 · Gallery and local measurements

The first `pnpm exec playwright test e2e/accessibility-reflow.spec.ts --project=chromium-desktop -g "at 320px" --workers=1 --retries=0` found 60 photos where the new test expected 38. With the [shared selection](../../e2e/performance-gallery.ts), the same test passed with 38 total and 18 after keyboard selection of Family. The fixture test rejects missing entries and duplicate IDs. The 60-file library stays available.

A private loopback check initially matched 0 of 38 T050 IDs in order. With the private loader it then got HTTP 400 because the test adapter capped every WebP at 200 KiB. After applying the shared variant limits, the same check matched all IDs and verified every served card byte against T050. The private run checks the ordered metadata and [152-object digest](./evidence/t050-portfolio-cpu-20261203.json) before seeding. The 114 WebPs represent 24 landscape and 14 portrait photographs. The full files measured 135,602–678,058 bytes, cards 32,908–134,024 and thumbnails 9,684–26,054. None carried EXIF, XMP or IPTC metadata. Publication permissions and final descriptive alternatives remain separate owner checks.

With `RI_GET_PROFILE=release` and `CI=true`, run `pnpm exec playwright test e2e/performance.spec.ts --project=chromium-desktop --workers=1 --retries=0`. Set `RI_STUDIO_BENCHMARK=1` for the [private local run](../../e2e/fixtures/performance/README.md#private-local-run). Both runs used the [mobile profile](./quickstart.md#search-accessibility-and-performance-checks), 200 synthetic clients, a 200 ms test CAPTCHA and simulated delivery. The [synthetic run](./evidence/t068-release-38-20261217.json) passed all seven cases. Each p95 uses rank 95 of 100 measurements after 10 warm-ups at concurrency five.

The first [studio run](./evidence/t068-studio-38-20261217.json) passed six cases and missed the cold Portfolio target. The median was 3,623.78 ms. Two LCP samples measured 2,532 and 2,504 ms. At 375 × 812 the first landscape photograph left a second image visible. In a separate trace the second card finished at 3,533 ms. Three offscreen cards had started at the same time.

The initial `pnpm exec vitest run apps/web/tests/portfolio.test.tsx -t "mobile Portfolio upgrades only"` found that the offscreen preview was already gone. The test now has the longer name in the traffic section. [Gallery](../../apps/web/app/components/Gallery.tsx) now upgrades previews within 200 px of the viewport. The first photo, layout, responsive sources and script-free output are unchanged. The test now passes and checks observer cleanup. The second card completed at 2,707 ms in the next trace.

Both repeats using `-g "five cold mobile"` passed all ten route medians with the same photographs and five fresh contexts per route. The studio record retains all 150 visits, including the initial failures, the first fix and the final scroll behavior. The table uses the final run. API, session, code and inquiry timings come from the first run.

| Check | Studio benchmark result |
| --- | --- |
| Portfolio median | 2,798.10 ms, down 825.68 ms. All five visits transferred 195,474 bytes of visible images. |
| Verified session median | 2,298.42 ms |
| Largest values across the repeat | 209,277 bytes of JS, 195,474 bytes of visible images, 2,440 ms LCP, 0.0105 CLS |
| 24 GET operations | Highest p95 of 123.40 ms on `/admin/checklist` |
| Session view, verify and forget | p95 of 54.76, 52.48 and 37.33 ms respectively |
| 20 independent inquiries | All reached visible acceptance in 894.41–1,404.79 ms |
| Code requests | 537.59 ms p95, maximum of 645.60 ms including all ten warm-ups |

Mobile and desktop field data remain insufficient for p75 LCP, INP and CLS. The earlier synthetic Portfolio and verified session medians were 2,228.03 and 2,213.49 ms. Use the studio figures for private release planning.

### T068 · Traffic and recovery at 38 photos

The [request counts and projections](./evidence/t068-traffic-38-20261217.json) use Chromium at DPR 1, cache enabled and a fresh context per width and journey. Each image scrolled into view and decoded at card resolution. Deferring every upgrade until approach alone fetched 37 extra thumbnails on mobile. In `pnpm exec vitest run apps/web/tests/portfolio.test.tsx -t "mobile Portfolio prioritizes visible"`, six preview sources incorrectly remained after scrolling. The passing implementation resumes native lazy loading on the first scroll and disconnects its observers.

Cold studio Portfolio at 375 × 812 fetched 38 cards and ten thumbnails. A repeat reused those 48 images and fetched 20 more thumbnails. The Home → Portfolio → Family journey fetched 38 cards and 22 thumbnails on the first run and 38 plus 21 on repeat. At 1,280 × 900 it fetched just 38 cards. On the last page, one 25-second interval and one focus return each generated one bootstrap read. Use the larger three-page observation of 60 network image requests per visit. Counts depend on viewport and scrolling.

The [traffic assumptions](./plan.md#renderer-cpu-and-included-usage) give 501 and 1,503 document loads, 835 and 2,505 visible minutes, 2,004 and 6,012 periodic reads and 167 and 501 focus returns. Each document also has a renderer read and a browser read. An uncached read used 74 batch rows plus two lifecycle reads. Each network image adds two rows and one R2 Class B operation. The [fixed studio workload](#traffic-and-recovery-storage) now uses 241,817 D1 reads and 34,669 writes per day. The model assumes no edge savings.

| Resource | Normal day | Busy day | Busy plus account usage | Remaining with account usage |
| --- | ---: | ---: | ---: | ---: |
| [Workers requests](https://developers.cloudflare.com/workers/platform/pricing/) | 22,322 | 48,708 | 58,648 | 41,352 |
| [D1 reads](https://developers.cloudflare.com/d1/platform/pricing/) | 503,005 | 1,025,381 | 1,225,684 | 3,774,316 |
| [D1 writes](https://developers.cloudflare.com/d1/platform/pricing/) | 34,669 | 34,669 | 129,944 | -29,944 |
| [Durable Object requests](https://developers.cloudflare.com/durable-objects/platform/pricing/) | 12,302 | 18,648 | 19,319 | 80,681 |
| [R2 Class A over 31 days](https://developers.cloudflare.com/r2/pricing/) | 134,602 | 134,602 | 231,461 | 768,539 |
| [R2 Class B over 31 days](https://developers.cloudflare.com/r2/pricing/) | 373,457 | 994,697 | 1,071,419 | 8,928,581 |

These comparisons use the [December 16 account observations](./evidence/t068-account-20261216.json) and Free references. Adding the observed recovery peak exceeds daily D1 writes by 29,944. Without the two rehearsal days, the measured peak plus modeled demand is 37,579 writes. A [lower-load recovery window or capacity decision](#t068--d1-restore-scheduling) is still necessary. T066 measured 6,206,841 bytes, with another 6,162,705 bytes per delayed daily copy. Thirty copies plus two delayed cleanup days and held objects total 197,219,126 bytes. Combined with observed peak usage that leaves 9,766,058,912 bytes against the [10 GB-month reference](https://developers.cloudflare.com/r2/pricing/) if sustained. This stress case uses the recovery fixture. Final full-size media, account usage, plan and Durable Object duration still need confirmation.

### T068 · Hosted CPU on the participant build

At 05:13 UTC [Wrangler deployment status](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deployments-status) showed both [December 15 versions](#t075-private-deployment) at 100%. Their local module digests matched the recorded deployed digests. A read-only D1 count confirmed the gallery mix. The [ten observations](./evidence/t068-cpu-38-20261217.json) cover this participant build. No deployment or mode changed.

Each predeclared pair started after 21.5 seconds for bootstrap expiry. The second GET followed the first immediately. All ten returned HTTP 200 with identical HTML, 38 ordered figures, matching card links and alternatives, and the same ordered embedded gallery. All five cache readbacks were hits. [Provider logs](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/) matched all ten web requests by label and version. The record keeps the corresponding API CPU and local gateway time separate.

| Web CPU in ms | Pair 1 | Pair 2 | Pair 3 | Pair 4 | Pair 5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| After bootstrap expiry | 2 | 15 | 1 | 2 | 9 |
| Warm | 1 | 3 | 3 | 2 | 2 |

The maximum of **15 ms** exceeded the [Free reference of 10 ms](https://developers.cloudflare.com/workers/platform/pricing/). The earlier T050 result applies to its own build. The current account plan and effective CPU limit remain unverified. T068 requires the exact qualified release pair, the applicable budget and a fresh cohort. Follow the [optimization and cost procedure](./plan.md#renderer-cpu-and-included-usage) if the candidate exceeds that budget. A paid plan would require Rebekah’s approval and starts at [USD 5 per account per month](https://developers.cloudflare.com/workers/platform/pricing/).

### T065a and T065k · Local release safeguards

- `pnpm exec vitest run scripts/tests/release-config.test.ts -t "T074 requires the final off probe"` originally accepted an off release with an enabled observation that was undated, simultaneous or one millisecond later. Both modes now reject all three cases. Off-only qualification can omit the enabled observation.
- `pnpm exec playwright test --config playwright.predecessor.config.ts --workers=1 --retries=0` initially received no 202 because the local browser gateway stopped the POST. The [isolated package harness](../../scripts/cloudflare-recovery-rehearsal/predecessor-browser.ts) now runs both archived Workers and their assets with local D1, R2 and simulated CAPTCHA and mail. The [December 17 ZIP](#t065a-t065b-and-t065k--candidate-checks) beginning `ff509a9b` passed all four cases in Chromium and again with `RI_SYSTEM_CHROME=1`. Home and all three services withdrew portraits during a delayed read. Contact retained the draft, studio address and accepted, rejected or uncertain outcome across a failed refresh. Only explicit retry after rejection sent a second request. Receipt confirmation sent none.
- `pnpm exec vitest run --config scripts/cloudflare-recovery-rehearsal/packaged-001.config.ts` passed 43 selected cases with 17 skipped. The fixture checks do not establish protected production package identity, continuous serving history, live mail or cutover readiness.

### T067 and T069 · Local verification

The final `pnpm check` passed formatting, lint, types, 1,213 tests with one skip and the production build. The repository privacy scan and a new offline application build passed. Chromium, Firefox and WebKit passed the combined 25 gallery and reflow cases. After the image-loading change, the 15 reflow cases and ten script-enabled and script-free category cases passed without retries across the five configured projects. The artifact checks covered both failures and successes. The dependency gate passed with a low-severity development finding for `minimatch@11.0.8`.

The new offline V1 fixture passed the packaged sharing-on and sharing-off test. Its API digest is unchanged from the [previous fixture](#t065a-t065b-and-t065k--candidate-checks). The web and static digests changed.

| Local fixture | SHA-256 |
| --- | --- |
| ZIP | `11676a027a076aba2225fa74b8a2f5015d9323fe49bb62f4dcf416a478e90e4a` |
| API | `59704e286395dce4d76469ac536ec896cf581a4bc3f113957c2d3996d3aca4b8` |
| Web | `bfd0f107c4ac085943e739b2bd6a6fe9a05de82a88721239983a8c6fcdeb3285` |
| Assets | `f1a436b46410f7f5a8714cde2bbfe146711e5411d61877fa41249e0d485b9116` |

The production candidate still needs matching T071 and T074 records and hosted Quality. Physical devices, representative screen reader review, participant observations, owner decisions and protected cutover remain open. No private deployment, production change or live mail was performed.

## December 17 UTC recovery verification

The working tree started at `04b6fa9fde42ed2ebe696a8d16d95e23ea37d893`. The measurements below use synthetic data. The read-only checks of the private participant pair did not change its deployment or data.

### T065b · Cache evidence before reopening

The [recovery procedure](./quickstart.md#external-derivative-checks) requires evidence for every excluded derivative during the current closure. In `pnpm exec vitest run scripts/tests/release-gate.test.ts -t "restored target keeps"`, the two cases should have refused reopening with just a method and key list. Both resolved successfully before the fix, accepting an unverified purge or expiry.

Both cases passed after the change. The owner now records the confirmed block, validates scope and timing before invoking the opening callback, and retains the evidence across restart. Neither a missing variant, a stale pause, a pre-block timestamp nor a future result opened either host. With a synthetic 25-second effective lifetime that includes five seconds of stale serving, expiry at 24,999 ms failed and 25,000 ms passed. Operators must still establish the actual purge or effective lifetime. The test does not observe a provider cache.

All five cases in `pnpm exec vitest run scripts/tests/release-config.test.ts -t "V1 production transition and recovery"` passed. After a failed private probe, the recovered pair stayed blocked with missing clearance and with evidence from the previous pause. The correct proof survived Settings release and final verification. The combined release gate, configuration, routing, scheduled dispatch, recovery and promotion suites passed 194 tests. The external six-URL checks under T076l remain outstanding.

### T068 · Local performance

With `CI=true` and `RI_GET_PROFILE=release`, `pnpm exec playwright test e2e/performance.spec.ts --workers=1 --retries=0` passed the six existing benchmarks in Chromium desktop. The other projects skipped the single-run checks. The [release measurements](./evidence/t068-release-20261217.json) include the exact GET inventory, five cold visits per route, all 20 inquiry times and the additional code-request case below. Every API p95 was independently recalculated at rank 95 of 100 after 10 warm-ups with concurrency five.

| Synthetic workload | Local result |
| --- | --- |
| 60 photos, 200 clients, [mobile profile](./quickstart.md#search-accessibility-and-performance-checks) | Portfolio median 2,275 ms, verified session 2,251 ms. All ten routes under 3 seconds. |
| Highest measurements in 50 visits | 219,158 bytes of JS, 65,404 bytes of above-fold images, LCP 1,936 ms and CLS 0.0105. Insufficient mobile and desktop field data for p75 LCP, INP and CLS. |
| 24 GETs, session view, verify and forget | Highest GET p95 was 82.09 ms for `/admin/pages/newborn`. The three session p95s were 60.32, 64.34 and 47.18 ms respectively. |
| 20 independent mobile inquiries | All reached visible acceptance in 892.24–1,417.23 ms. None failed or took five seconds. |
| Code request, 200 ms synthetic provider delay | 110 accepted requests with matching synthetic codes. After 10 warm-ups, p95 was 519.38 ms. Maximum including warm-ups was 578.59 ms. |

The additional release test ran with `pnpm exec playwright test e2e/performance.spec.ts -g "code requests meet" --project=chromium-desktop --workers=1 --retries=0` and separate report directories. Before instrumentation the first group produced zero timings instead of five. The helper now measures each request through its response body. The same test passed and attached numeric timings separately from the 500 ms operations. The artifact scans cleared the performance report, failed control and successful rerun. No live verification mail was sent.

### T068 · D1 restore scheduling

**The three-day average in the earlier estimate cannot be used as a schedule.** Run `pnpm exec vitest run apps/api/tests/recovery-rehearsal.test.ts -t "capacity rehearsal loads" --silent=false --reporter=verbose`. The seed wrote 66,200 rows locally and its retry wrote zero. With 200 clients and 16,600 verification messages the [restore](../../apps/api/src/services/backup.ts) reported 1 write in the first batch and 88,468 in the single import and revision-renewal batch. These are D1 batch counts. Separate statements, other databases and follow-up work also consume quota.

| Work on one UTC day | Writes for this work | Plus the [34,669-write daily model](./evidence/t068-traffic-20261216.json) | Remaining against [100,000 Free writes](https://developers.cloudflare.com/d1/platform/pricing/) |
| --- | ---: | ---: | ---: |
| Local seed | 66,200 | 100,869 | −869 |
| Local restore batches | 88,469 | 123,138 | −23,138 |
| [Observed November 27 account day](./evidence/t068-account-20261216.json) | 95,275 | 129,944 | −29,944 |

The import alone exceeds the modeled 65,331 writes available for other work. Even scheduling the seed and import on separate days leaves both over budget at that load. The local restore batches leave at most 11,531 writes for everything else. The observed account day leaves 4,725. Before promotion, Rebekah needs either a demonstrated lower-load window with allowance for the entire recovery or an approved capacity change. Keep the restore atomic.

The account billing token reported expiry on November 24 and the subscription read returned HTTP 401. The account plan and any paid budget remain unverified. Wrangler reported 100% of private traffic on each [December 15 participant version](#t075-private-deployment). A read-only count returned 38 gallery rows. This pair remains reserved for T075. The release CPU cohort, physical devices, participant results and protected cutover are still open. See the [revised 38-photo benchmark](#december-17-benchmark-and-release-checks).

### T065a, T065b and T065k · Candidate checks

The [offline package procedure](./quickstart.md#protected-release-preparation) used the public CI fixture settings and a fresh ZIP for each build. Each ZIP was independently hashed and its digest supplied to the archive tests.

| SHA-256 | V1 | Bounded 001 |
| --- | --- | --- |
| ZIP | `554a944ef106901bda0e6a728a269b8d11e92dcb6e6205467ff752dd06e8afb3` | `ff509a9b46cce76308930e9fa433176524dc588fd1a7beb26242869f2a32de20` |
| API | `59704e286395dce4d76469ac536ec896cf581a4bc3f113957c2d3996d3aca4b8` | `f44a16c161e1576bd6abddb5b45bbad5a49ac8df58b658f2f03335fe6615abf4` |
| Web | `17b30f0200df82a5276390bbeba2e3d8ba231f0225eccb70962df9aa834d9816` | `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` |
| Assets | `4730c181440daa992fb2d207454c530560aff0114f830715fc41f41d89fd76ed` | `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` |

The V1 package passed both modes. The packaged 001, legacy questionnaire and legacy write suites passed 43, 4 and 49 selected cases. Chromium verified withdrawal, expiry and recovery against the 001 ZIP on Home and the three service pages without retries. The privacy scan cleared both files. Both web and asset manifests match the prior local fixtures. Both API manifests changed. The previous T071 result cannot qualify the changed V1 delivery digest.

At 03:42 UTC, both app and API custom domains were still bound to `ri-t071-tester`, the apex served branding, and the production zone had zero Worker routes. The two rehearsal Workers had no public domains, workers.dev or preview URLs. Both reported `standard` usage with no explicit CPU setting visible. The routing check `pnpm exec tsx scripts/release-ingress.ts verify` refused the unexpected binding. The GitHub environment inventory contained only branding and live mail.

Using the real task lists, both V1 promotion modes, activation and bounded publication refused the open 001 T001. The exposure check independently rejected the missing reviewed serving history. The ten open 001 items are T001, T023, T025, T057, T058, T060, T061, T063, T066 and T067. T070 still lacks the individual permission records and all five Pixieset checks.

At 03:41 UTC the [live privacy policy](https://radiantimagesct.com/privacy) returned HTTP 200. The complete Gmail sentence and December 2 date matched `apps/web/tests/branding.test.tsx`. T072 still needs the review notification evidence. No email, reviewer contact, deployment, billing change or traffic switch occurred.

### T067 and T069 · Browser and release checks

The local release profile used Playwright 1.65.1 with Chromium 159.0.8154.6 desktop and mobile, Firefox 159.0 desktop and WebKit 27.2 desktop and mobile. Both mobile projects use emulation. Actual current and previous major versions, physical devices and representative screen-reader journeys remain open under T067.

With `CI=true` and `RI_GET_PROFILE=release`, the final `pnpm check` passed formatting, lint, type checks, 1,211 tests across 97 files and production builds. The only skip was the opt-in diagnostic below. `pnpm security:secrets` cleared 732 files. The dependency gate reported no production advisories and one low-severity development advisory. Playwright discovered 640 cases in 19 files, including the new single-run code benchmark.

The two-stack isolation test passed separately. All 24 Chromium smoke cases passed with two workers and no retries, including the Settings sender check at both sizes. The opt-in diagnostic trial passed with `RI_VERIFY_DIAGNOSTIC=1`, including the expected inner failure, retry, readable trace, masked screenshot and privacy check.

With performance measured separately, `pnpm exec playwright test --grep-invert 'performance\.spec\.ts' --workers=4 --retries=0` produced 599 passes, five opt-in diagnostic skips and one failure. The privacy scan cleared nine files. All 35 cases in the two accessibility suites and `security.spec.ts` passed. Each project passed the Settings sender case, same-database 001 upgrade, archived feed withdrawal, both open-editor scenarios, previous Contact draft and three delayed inquiry outcomes.

The four-worker run reached Client details on mobile Chromium but still showed “Loading client…” at the five-second heading assertion in `e2e/clients.spec.ts`. The consecutive form value checks had passed. Five isolated repetitions of the owner workflow passed with one worker and no retries. Passive measurements from browser request to response headers recorded 15 creation responses (201, 23–1,045 ms) and 65 detail responses (200, 18–29 ms). These timings cover the repetitions only. The original timeout remains unexplained. No timeouts or assertions changed.

Repeating the full command with `--workers=3 --retries=0` passed all 600 active cases with five diagnostic skips, including the original mobile workflow in 6.2 seconds. The privacy scan cleared seven files. Together with the seven separately run performance checks, 607 active cases passed locally.

Visual inspection of 18 Chromium desktop pages from six synthetic print and download files found the three services in order without clipping or overlap. The baseline print and download both showed $250.00, and both updated versions showed the long Family package name at $350.50 with the other services unchanged. The ID-free publication showed $264.50 for each service and the stale-price recovery file showed Family at $345.50. Revision footers agreed within each document and across each print/download pair. Poppler warned about missing Symbol and ArialUnicode display fonts. The displayed text and bullets were intact. `scripts/check-pricing-pdf.py` verified all six documents with PyMuPDF and pypdf.

### T069 · Hosted Quality on the pushed revision

[Quality run 49968144967](https://github.com/sg921216/radiant_images/actions/runs/49968144967/job/154019606638) passed on `04b6fa9` at 04:11 UTC. It verified the [Contact correction](#hosted-quality-and-the-full-contact-form) after the earlier Firefox and WebKit failures. Formatting, lint, type checks, dependencies, secrets, production builds, 1,211 tests, 49 legacy tests, 43 packaged tests, the packaged Chromium journey, controlled diagnostic and stack isolation passed. The release suite recorded 606 passes, 29 skips and no flakes. The final privacy scan cleared ten files. The separate PR smoke and failure-only artifact upload did not apply to this successful dispatch.

That commit predates the recovery evidence checks and the new code-request benchmark. T069 still requires hosted verification of the final revision.

## December 16 recovery and account checks

The working tree started at `415920300f640987cb9d53fd0f90d1a503787113`. All local application checks used synthetic data. The [Quality run on the pushed commit](https://github.com/sg921216/radiant_images/actions/runs/49915666855) covers that revision only. The working tree changes below still need hosted verification. No deployment, participant data change, live message, Google notification or billing change occurred.

### Release control regressions

| Task and command | Reproduction before the fix | Result after the fix |
| --- | --- | --- |
| T065b · `pnpm exec vitest run apps/api/tests/scheduled-dispatch.test.ts -t "installation runner recovers"` | On both an original and an already qualified 001 installation the open intent persisted when the operation never reached the provider. Restart left the claim in resume with an open pending, even after both hosts were confirmed blocked. A stale reconciliation was an unknown request. | Both cases passed. An inconclusive check preserves the original claim and token. Verified denial on both hosts with the matching token clears obsolete cache proof, retains the write-resume marker and starts a fresh pause. Restart captures again without another deployment. Stale acknowledgements return 409. A lost response after a successful opening still reconciles without another open. |
| T065a, T079 and T080 · `pnpm exec vitest run scripts/tests/live-mail-trial.test.ts scripts/tests/release-config.test.ts -t "after cleanup\|future trial results"` | Both trials exported a passing result with a receipt one millisecond after cleanup. Both release modes accepted required evidence with a future completion time. | All four cases passed. Sealing and replay use the same timing bounds. Invalid cohorts end with sharing off, no qualifying export and no repeat sends. Both modes reject a future T071 completion. Sharing on also rejects future T073 evidence. Sharing off remains independent of T073. |

The live-mail, receipt-review, release-config, release-gate and release-routing suites passed 132 tests. The controlled cases used no external provider. The T071 entry below remains specific to its historical archive. A new production API digest requires matching delivery evidence.

### Offline packages and rollback

`pnpm exec tsx scripts/package-application.ts` and `pnpm exec tsx scripts/package-predecessor.ts` produced the following local fixtures with public test configuration. The latter uses 001 revision `bfed491b7ad99422e07d10e144a664737dfddd3a`. The archives were independently unpacked with SHA-256 verification. These identities do not qualify a protected upload.

| SHA-256 | V1 | Bounded 001 |
| --- | --- | --- |
| ZIP | `1fba6bab7d0e0912b5b153c1eae1e7d098689d198c648421855a44391f92e04f` | `90b69cdeb6c33cc1f76d0c2859c92641e8c14f57b02b2f4fb3cfdb5dbcdf1dca` |
| API | `5a095180969c0b70753d13ead54531e57b81c00d8fd516323a28594dd3c7ba42` | `c21e8ecefd68111974d4d1ac82f874cf5af68efab2426558a0798909af9e0c6a` |
| Web | `17b30f0200df82a5276390bbeba2e3d8ba231f0225eccb70962df9aa834d9816` | `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` |
| Assets | `4730c181440daa992fb2d207454c530560aff0114f830715fc41f41d89fd76ed` | `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` |

The V1 archive test passed in both sharing modes. The T019 restore tool retained SHA-256 `8bd86115d9b7e4d57087afb4294deb9d0d8f0e0a66289cf07a256eee7ed7a6d6`. Under `scripts/cloudflare-recovery-rehearsal/`, the Vitest configurations `legacy-questionnaire.config.ts`, `legacy-write.config.ts` and `packaged-001.config.ts` passed 4, 49 and 43 cases respectively. The packaged Chromium predecessor test passed Home and the three service routes through delayed refresh, expiry and recovery. The privacy scan cleared both files.

The six `private pause capture and rollback` cases cover backup and simulated bookmark restore with a current approval, complete withdrawal or loss of the pinned permission proof between restoration and finish. Only a currently approved photo appeared on eligible feeds. The archived feed remained empty. Withdrawn photos and those without permission proof returned 404 on every derivative. These regressions passed with the existing restore logic. T065k and T076 still need the exact protected 001 pair, tooling and rehearsal results.

### Browser and local quality checks

On Windows 11 Pro build 26300.10251, installed Chrome 158.0.8127.109 and Edge 159.0.4402.55 each passed 94 cases with three workers and no retries. The Playwright runs used the named installed channels at 1280 × 900 and the viewport sizes selected by the tests. They covered `accessibility`, `accessibility-reflow`, `security`, `portfolio`, `inquiry`, `gallery`, `pricing`, `clients`, `client-session` and `settings`. This includes the three delayed 001 inquiry outcomes. Both artifact scans passed.

Installed Firefox 162.0.1 used WebDriver BiDi, a fresh headless profile and the local 60-image fixture. The first inactive window reported `document.hasFocus() === false`, so that attempt could not establish visible focus. In a focused window at 320, 768 and 1280 px, Tab reached Family with a solid 3 px outline. Enter selected the current category and reduced the list from 60 to 20. All initially visible images loaded, as did all 20 filtered images during scrolling. Reduced motion was active and neither state overflowed horizontally. This resolves the earlier lazy-image uncertainty for those views. T067 still needs the remaining browser versions, device journeys and representative screen-reader checks.

Visual review of five three-page pricing files per installed Chromium browser, with PyMuPDF bounds checks and pypdf text extraction, found no clipping, overlap or missing service sections. The baseline print and PDF agreed at $250.00. Both showed Family at $350.50 after the update and the other two services unchanged. Revision footers matched across all pages and each print/download pair. The ID-free publication download showed $264.50 for each service.

With `CI=true` and `RI_GET_PROFILE=release`, `pnpm check` passed formatting, lint, types, 1,211 tests and production builds. The opt-in diagnostic trial passed separately with `RI_VERIFY_DIAGNOSTIC=1`, including the controlled failure, retry, trace, masked screenshot and privacy checks. The separate `pnpm e2e:isolation` run passed. Dependency checks reported one low-severity development advisory and zero production advisories.

The installed Firefox follow-up used the local fixture, a synthetic owner grant, a synthetic private code and axe-core 4.14.0 via the browser’s BiDi script interface. Each width covered eight public pages, filtered Portfolio, a pending questionnaire, 13 admin pages, a private verification error and a verified session. All 75 scans reported zero horizontal overflow and zero violations for the WCAG 2.0 and 2.1 A/AA and 2.2 AA tags. On every public route Tab reached Skip to content and Enter moved focus to main. On the private form Tab reached Request email code followed by the code field. The incorrect entry produced an error before successful verification. This was automated keyboard testing.

The local release suite ran the performance file alone with one worker and the remaining files with four. All 605 remaining cases were accounted for, with 120 passes per project and five opt-in diagnostic skips. Chromium 159.0.8154.6 desktop and mobile, Firefox 159.0 desktop and WebKit 27.2 desktop and mobile all passed the Settings sender-evidence case. The final scan cleared 14 files. Across both runs, 606 passed and 29 were skipped with zero failures or retries. The mobile projects emulate devices.

The separate `pnpm e2e:smoke` run passed all 24 cases including the sender-evidence check on both Chromium projects. The privacy scan cleared 16 files. An isolated fixture imported the release Playwright configuration with CI active. A focused test was refused with exit 1. A separate intentional first-attempt failure passed its only retry and still exited 1 as a flake. The hosted workflow runs the privacy scan even after failure and permits failure artifacts only after that scan passes, with seven-day retention.

### Hosted Quality and the full Contact form

[Run 49915666855](https://github.com/sg921216/radiant_images/actions/runs/49915666855/job/153840545461) on `4159203` passed formatting, lint, types, builds, dependency and secret scans, 1,203 tests, 45 legacy cases, 39 packaged cases, the packaged browser journey and its privacy scan, the controlled diagnostic and two-stack isolation. The release matrix recorded 604 passes, 29 skips and two flakes. Both retries passed. The workflow correctly failed on flakes and the final scan cleared 14 files. The full local suite above preceded the subsequent test-only correction.

In `e2e/inquiry.spec.ts` the full private Contact relay failed to check Children are participating in Firefox and obtained no accepted form response in WebKit. A temporary click listener recorded whether Message and Referral source were filled when synthetic verification was clicked. With `pnpm exec playwright test e2e/inquiry.spec.ts -g "private target browser.*full" --project=firefox-desktop --project=webkit-desktop --workers=4 --repeat-each=6 --retries=0`, four of six Firefox attempts clicked too soon. The six WebKit cases passed, so the original WebKit response failure was not independently reproduced.

The test now waits for the declared field values, including the checkbox, before completing synthetic verification. It retains the real candidate form, single POST, exact request ID and single synthetic send assertions. All 12 repeated cases passed with the listener. After removing the listener, `pnpm exec playwright test e2e/inquiry.spec.ts -g "private target browser|private trial fills" --workers=5 --repeat-each=3 --retries=0` passed 120 of 120 across all five projects. The privacy scan cleared 29 files. The live browser, mail target and retry policy were unchanged. A clean hosted result on the final revision is still required.

### Local release profile

The [22:22 UTC performance results](./evidence/t068-release-20261216-2222.json) include the exact 24 GET operations, three session operations, all 20 inquiry timings, 50 cold mobile timings and a separate code-request sample. `pnpm exec playwright test e2e/performance.spec.ts --workers=1 --retries=0` passed six cases and the artifact check cleared seven files. The remaining four projects each skipped the six single-run benchmarks by design. The lab used release mode, Chromium 159.0.8154.6, 60 synthetic photos and 200 clients.

| Check | Result |
| --- | --- |
| Five fresh visits per route, 375 × 812, 4× CPU slowdown, 150 ms latency, 1,600/750 kbps | Median usable time was 2.236 s on Portfolio and 2.211 s on a verified session. All ten route medians were under 3 s. |
| Maximums over 50 visits | 219,162 JavaScript bytes, 65,404 above-fold image bytes, LCP 1,944 ms and CLS 0.0105. |
| Each operation at concurrency five with 10 warm-ups and 100 measured requests | Rank 95 recomputed from each series gave a maximum GET p95 of 247.53 ms on `/admin/config`. Session view, verify and forget p95s were 62.73, 61.14 and 44.44 ms. |
| Independent Contact form submissions | All 20 reached visible synthetic acceptance in 888.56–911.01 ms. Zero failures or samples at or above 5 s. |
| Separate `/client-session/request-code` probe through response body | Used `performanceSessionCode` on distinct clients, groups of five with fresh quota windows and a 200 ms synthetic provider delay. All 110 returned 202 and supplied a code. Excluding 10 warm-ups, p95 was 531.44 ms and maximum was 623.52 ms against the separate 4 s deadline. |

### Account usage and recovery decision

**Decision for Rebekah before promotion.** Adding the modeled 34,669 daily writes to the observed 95,275-write recovery day gives **129,944 writes**, exceeding the [D1 Free daily limit](https://developers.cloudflare.com/d1/platform/pricing/) by **29,944** in either scenario. Confirm the actual account plan and choose a verified schedule within the allowance or approve a cost change before relying on that overlap. No upgrade is assumed.

The [account measurements](./evidence/t068-account-20261216.json) cover November 15 through December 15 UTC inclusive. The calculation adds account peaks to the [traffic model](./evidence/t068-traffic-20261216.json). It uses the higher daily peak from short and 31-day Analytics queries and sums R2 operations over the whole window. The peaks for different metrics can occur on different days. Overlap may count shared activity twice. These are stress estimates against published Free allowances. The billing period and the account entitlement remain unverified.

| Measure | Account baseline | Normal combined | Remaining | Busy combined | Remaining |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Workers requests/day](https://developers.cloudflare.com/workers/platform/pricing/) | 9,940 | 36,771 | 63,229 | 72,175 | 27,825 |
| [D1 rows read/day](https://developers.cloudflare.com/d1/platform/pricing/) | 200,303 | 788,512 | 4,211,488 | 1,468,536 | 3,531,464 |
| [D1 rows written/day](https://developers.cloudflare.com/d1/platform/pricing/) | 95,275 | 129,944 | −29,944 | 129,944 | −29,944 |
| [Durable Object requests/day](https://developers.cloudflare.com/durable-objects/platform/pricing/) | 671 | 12,973 | 87,027 | 19,319 | 80,681 |
| [R2 Class A, 31 days](https://developers.cloudflare.com/r2/pricing/) | 96,859 | 231,461 | 768,539 | 231,461 | 768,539 |
| [R2 Class B, 31 days](https://developers.cloudflare.com/r2/pricing/) | 76,722 | 589,958 | 9,410,042 | 1,490,756 | 8,509,244 |

Single-day D1 queries grouped by database at a reported sample interval of one confirmed 68,439 recovery writes on November 26 and 94,776 recovery writes plus 499 other writes on November 27. Excluding those two dates, the observed peak of 2,910 plus the model leaves 62,421 writes per day. An even split of 163,215 recovery writes over three days would leave 8,016 per day if the work can be separated safely. This arithmetic does not establish operational feasibility. Keep atomic restores intact and preserve release ownership throughout.

The daily peak sum across R2 buckets was 36,721,962 bytes. Adding the T066 two-day cleanup delay scenario of 197,219,126 bytes leaves 9,766,058,912 bytes if sustained against the [10 GB-month Standard allowance](https://developers.cloudflare.com/r2/pricing/). Peak observed Durable Object duration was 166.623566 GB-s. November 15 had no Durable Object observation. Sampled storage activity does not establish stored volume. The account-wide series includes errors and cannot establish individual application reliability. T068 still needs the plan, storage and deployed CPU evidence, including ten matched renderer requests on the release benchmark. Production field p75s remain unavailable.

### Protected release status

Using the actual task lists, `prepareRelease('preflight', …)` blocked promotion with sharing off and on and blocked activation. The bounded predecessor gate refused publication too. All four reported 001 T001 as the first open task.

At 22:02 UTC, the read-only inventory still showed `ri-t071-tester` on both application hosts, branding on the apex, the separate trial operator and zero zone routes. `pnpm exec tsx scripts/release-ingress.ts verify` refused the application host mapping. The private candidate still served web `24c755cd-bd77-4a16-9d63-4933bb4edc0e` and API `1a831f1e-14d1-4184-b8ce-25f9aaa363ca` at 100% each. No explicit renderer CPU setting was visible. The account audit and subscription reads returned 403. The available GitHub environments covered branding and live mail. Production and separate cutover targets were unverified. T065a, T065b and T076 remain open for the serving history, protected workflow, identities, routing and rehearsals.

The inherited 001 gates still open are T001, T023, T025, T057, T058, T060, T061, T063, T066 and T067. T070 still requires Rebekah’s approvals and verification of Pixieset passwords, download controls, favorites, expiry and search exclusion. At 22:16 UTC the [live privacy policy](https://radiantimagesct.com/privacy) returned 200 with the approved Gmail wording and December 2 date. Google review notification evidence is outstanding for T072. T073 awaits the authorized live cohort. Preserve the private participant build for T075 until Rebekah and the five desktop and five mobile starters complete the required walkthroughs. T074 follows T075.

## December 16 release follow-up

The working tree started from `f150e8f0caa701d0b8cefbe35d7c81fc8d678ee0`. Local checks used synthetic records. The hosted run tested that commit without the changes below. No application deployment, production routing change, live email or participant test occurred.

### Release and browser regressions

| Requirement and command | Expected behavior and first observed failure | Result after the change |
| --- | --- | --- |
| T065a · `pnpm exec vitest run scripts/tests/release-config.test.ts -t "prepared configs"` | Both V1 modes must reject a known portrait exposure with zero reviewed photographs. Both accepted it. An interval naming a serving build also accepted the text `"true"` as its traffic flag. | All three refusals passed in the same test. A documented unknown exposure may still have zero portraits after review. A serving interval permits an omitted flag or boolean false. |
| T067 · `pnpm exec playwright test e2e/accessibility-reflow.spec.ts --project=chromium-desktop --retries=0 --workers=1 -g "320px"` | Expect zero horizontal overflow. The saved verification address added 458 px and a verified session message added 1,307 px. | Long addresses and references wrap. The message keeps its line breaks. The same case passed at all three widths on five projects. |
| T069 · `RI_VERIFY_DIAGNOSTIC=1` with `pnpm exec vitest run scripts/tests/diagnostic-trial.test.ts` | Under simulated Actions metadata with an email in the pull request title the artifact scanner must exit 0. It exited 1. A local Actions-mode run of the packaged predecessor also passed the browser check but withheld one of two files. | Excluding automatic commit and diff capture and limiting Actions metadata to the revision restored a clean scan. The expected failed test and its one retry produced a readable failed step and masked screenshot. Both predecessor artifacts passed the original scanner. |

On Windows 11 Pro build 26300 the new test filtered 60 images to 20 by keyboard, saved an owner address, entered an incorrect code, then verified and read the message. It checked focus and tab order on the code form, reduced motion, overflow and automated WCAG A/AA rules through 2.2. All 15 combinations of 320, 768 and 1,280 CSS pixels passed with retries disabled on Chromium 159.0.8154.6 desktop/mobile, Firefox 159.0 desktop and WebKit 27.2 desktop/mobile. Running the two accessibility files and `security.spec.ts` through installed Chrome 158.0.8127.109 and Edge 159.0.4402.55 passed 7 each. T067 still needs the remaining actual current/previous browser combinations, physical devices, manual focus and screen reader checks and assessment of approved photo descriptions.

Installed Firefox 162.0.1 was limited to local public screenshots in fresh profiles. Its native captures showed one, two and three Portfolio columns at the three widths, with some lazy images still showing alternative text at capture. A separate Playwright Firefox check waited for image decoding. All visible photos loaded (2/2, 4/4 and 3/3 respectively), horizontal overflow was zero and the keyboard-focused skip link had a 3 px solid outline. Installed Firefox interaction and final image loading remain unverified.

### Quality workflow and recovery packages

[Quality run 49867781506](https://github.com/sg921216/radiant_images/actions/runs/49867781506) passed formatting, lint, types, dependency and secret checks, 1,203 tests, 45 legacy cases, 39 packaged cases and the Chromium predecessor journey. Its predecessor privacy scan withheld one file. The follow-up scan saw only one remaining file. The build, diagnostic, isolation and full browser steps did not run. T069 needs a new successful hosted run with the fixes.

Locally `CI=true` and `RI_GET_PROFILE=release` were set. The first `pnpm check` caught a missing computed line-break style in the private session component test. Restoring the inline style alongside wrapping passed 41 focused session and privacy tests. The repeated `pnpm check` passed formatting, lint, types, 1,203 tests in 97 files and production builds. The opt-in diagnostic passed separately. `pnpm security:dependencies` found no production advisories and one low-severity finding across all dependencies. `pnpm e2e:isolation` passed the two-stack scenario and `pnpm e2e:smoke` passed all 24 checks including sender evidence on both Chromium profiles. Each artifact scan passed. Playwright forbids focused tests, allows one CI retry and fails on flakes. CI scans after failure and limits retained diagnostics to seven days.

The 49.9-minute `pnpm e2e` run started before the local edits and collected 620 cases. The report shows 591 passes, zero unexpected failures and zero flakes. The 29 skips comprise 24 repeats of the six performance cases outside desktop Chromium and five opt-in diagnostic cases. Sender-evidence checks passed on all five projects. `pnpm security:artifacts` cleared all ten files. The 15 new reflow cases, diagnostic trial and updated performance profile ran separately on the edited tree. A single hosted run of the complete updated suite is still pending.

The local `legacy-write.config.ts` run passed 45 selected cases. Fresh fixture builds from `scripts/package-application.ts` and `scripts/package-predecessor.ts` passed the application archive test, the 39 selected `packaged-001.config.ts` cases and the delayed withdrawal scenario in `playwright.predecessor.config.ts`. The SHA-256 values identify only these local fixture inputs. They confer no protected release approval.

| Input | Application | Predecessor |
| --- | --- | --- |
| ZIP | `f77057878e1120b0658f6a131c5ea20c93bb00158ba559e03a6eee00bfeb436e` | `50ad73a6910b056890a9804c203d2b7b2b7b103a5c2f24413614ef8052a4403a` |
| API | `e1e2d1a88020ecdd2dfac9c52a2f311092a45b13879d4c9cfd8becde878bb4f6` | `e4a6eebbc2bcfd781c42b3d35bc8a122a883683a3f545154cc01a465c19fc451` |
| Web | `17b30f0200df82a5276390bbeba2e3d8ba231f0225eccb70962df9aa834d9816` | `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` |
| Static assets | `4730c181440daa992fb2d207454c530560aff0114f830715fc41f41d89fd76ed` | `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` |

For pricing, `scripts/check-pricing-pdf.py` and visual inspection of 18 rendered pages across six Chromium desktop print/download files found three readable service sections per document, matching revision footers and no clipping. Web, print and download agreed on the $250 baseline and $350.50 Family update. The ID-free and competing-edit fixtures showed their respective $264.50 and $345.50 prices.

### Release performance

At 18:30 UTC, `RI_GET_PROFILE=release` with `pnpm exec playwright test e2e/performance.spec.ts --project=chromium-desktop --workers=1 --retries=0` passed all six cases and the scanner cleared all five files. The [T068 release results](./evidence/t068-release-20261216.json) include the exact 24 GET operations, session p95s, cold timings and all inquiry and code timings. The run used Chromium 159.0.8154.6 in parallel with the separate browser matrix, synthetic photos and 200 clients.

- Five fresh contexts per route at 375 × 812, 4× CPU slowdown, 150 ms latency and 1,600/750 kbps gave median usable times of **2.338 s for the 60-photo Portfolio** and **2.281 s for the verified session**. All ten route medians were below 3 s. Across 50 visits, maximum JavaScript was 219,154 bytes, above-fold images 65,404 bytes, LCP 1,944 ms and CLS 0.0105. Both mobile and desktop have insufficient production field data for p75 LCP, INP and CLS.
- For each GET and session operation, 10 warm-ups preceded 100 requests at concurrency five. Rank 95 was recomputed from the measured samples. The slowest GET p95 was 209.24 ms for `/public/v1/bootstrap`. Session view, verify and forget p95s were 79.82, 69.51 and 60.04 ms respectively. All passed the 500 ms threshold.
- A separate local probe timed `/client-session/request-code` through the response body using `performanceSessionCode`, distinct clients, groups of five and a new quota window per group. Both token exchange and mail send had a 200 ms synthetic delay. All 10 warm-ups and 100 measured requests returned 202 with a retrievable test code. Measured p95 was 594.41 ms and maximum 768.80 ms against the separate 4 s deadline. The provider abort test also passed.
- All 20 independent mobile inquiries reached visible acceptance in 898.74–934.33 ms, with no slow or failed samples against the strict 5 s limit. All mail observations here used the test adapter. Live mailbox evidence is tracked under T071 and T073.

### Traffic and recovery storage

The [T068 traffic data](./evidence/t068-traffic-20261216.json) separates measured counts from assumptions. A local Chromium probe used the 60-photo fixture, DPR 1, a fresh cache-enabled context per viewport and network/cache events while scrolling and decoding all images. Cold Portfolio at 375 × 812 requested 60 cards and eight thumbnails. An immediate repeat reused all 68 and fetched eight more thumbnails. At 1,280 × 900 all 60 cold cards were reused. In a separate Home → Portfolio → Family visit the mobile browser fetched 60, 11 and 16 images and reused 80 card responses. Desktop fetched 60 and reused 80. Each document made an initial V1 read. Advancing 25 seconds and returning focus each triggered one more read.

Both scenarios use the 87 mobile network image requests per visit, three document loads, five visible minutes, one return and no assumed edge hits. Each document also causes one renderer service-binding read, counted for storage and coordination. Local Worker measurements summed D1 row metadata on the publication batch and counted private storage calls with 200 clients. The model uses 96 batch rows plus two lifecycle reads per uncached bootstrap and two D1 rows and one R2 Class B operation per network image.

The fixed daily scenario assumes 200 owner reads, 200 share changes, 1,000 each of initial views, code requests, verifications and remembered views, 20 inquiries, 288 maintenance runs and one daily backup. It uses the higher of two maintenance samples, one preflight per studio request and two coordinator admissions per non-preflight studio request. This adds 4,420 requests, 4,420 preflights, 289 scheduled invocations, 248,197 D1 reads, 34,669 writes and 4,342 Class A and 2,027 Class B operations before browsing. These are extrapolations from isolated operations with simulated delivery.

| Daily scenario | Visits | Documents | Visible minutes | Periodic reads | Return reads | Network images |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Normal | 167 | 501 | 835 | 2,004 | 167 | 14,529 |
| Busy | 501 | 1,503 | 2,505 | 6,012 | 501 | 43,587 |

| Reference allowance | Included | Normal | Remaining | Busy | Remaining |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Workers requests/day](https://developers.cloudflare.com/workers/platform/pricing/) | 100,000 | 26,831 | 73,169 | 62,235 | 37,765 |
| [D1 rows read/day](https://developers.cloudflare.com/d1/platform/pricing/) | 5,000,000 | 588,209 | 4,411,791 | 1,268,233 | 3,731,767 |
| [D1 rows written/day](https://developers.cloudflare.com/d1/platform/pricing/) | 100,000 | 34,669 | 65,331 | 34,669 | 65,331 |
| [Durable Object requests/day](https://developers.cloudflare.com/durable-objects/platform/pricing/) | 100,000 | 12,302 | 87,698 | 18,648 | 81,352 |
| [R2 Class A over 31 days](https://developers.cloudflare.com/r2/pricing/) | 1,000,000 | 134,602 | 865,398 | 134,602 | 865,398 |
| [R2 Class B over 31 days](https://developers.cloudflare.com/r2/pricing/) | 10,000,000 | 513,236 | 9,486,764 | 1,414,034 | 8,585,966 |

The [T066 capacity receipt](./evidence/t066-capacity-20261126.json) measured 42 objects and 6,206,841 bytes. Thirty 6,162,705-byte copies with live media, receipts and other objects project to 184,893,094 bytes. A two-day cleanup delay and a further 622 held bytes give 197,219,126 bytes. Sustaining that fixture for a month leaves about 9.8 GB of the [R2 Standard 10 GB-month reference](https://developers.cloudflare.com/r2/pricing/).

These Free plan comparisons cover the sampled workload only. Actual plan, shared usage, CPU, Durable Object duration and storage, real media sizes, expired caches, monitoring, retries, data growth and other mail and studio activity still need evaluation. T068 requires ten matched raw Portfolio renders on the qualified private release build, its deployed limit, individual and maximum front Worker CPU, API CPU and gateway timing. The existing participant build was left intact.

### Release decisions still outstanding

- T065a/b/k and T076 remain open. `pnpm exec tsx scripts/prepare-release.ts preflight` rejected promotion with sharing off, promotion with sharing on and sharing activation at open 001 T001. The [exposure inventory](#build-exposure-inventory) still lacks continuous history. At 18:08–18:10 UTC the account showed the branding Worker on the apex, `ri-t071-tester` on app and API, no matching production web script and no zone Worker routes. `pnpm exec tsx scripts/release-ingress.ts verify` refused the unexpected app mapping. The protected application environment and isolated cutover pair were absent. A current mapping cannot establish historical service or qualify rollback.
- T070 still requires Rebekah’s content and photo approvals including applicable guardian consent. Pixieset password protection, download controls, favorites, expiry and exclusion from search indexing are each unverified. The inherited 001 tasks T001, T023, T025, T057, T058, T060, T061, T063, T066 and T067 remain open.
- T072 · The [live privacy policy](https://radiantimagesct.com/privacy) returned 200 at 18:17 UTC with the approved Gmail verification-code wording and December 2, 2026 date. Notification of the open Google review is unconfirmed. T073 remains blocked and T071 applies to the earlier package.
- T075 · At 18:05 UTC the private web and API were still at 100% on `24c755cd-bd77-4a16-9d63-4933bb4edc0e` and `1a831f1e-14d1-4184-b8ce-25f9aaa363ca` respectively. The prior automated check remains separate from Rebekah’s unassisted walkthrough and the first-time visitor cohort of at least five mobile and five desktop starters. T074 follows that cohort.

## December 16 protected V1 release checks

These are local T065g, T065h and T065j results on synthetic records. See the [operator procedure](./quickstart.md#promoting-or-recovering-v1) and [private release contract](./contracts/README.md#private-scheduled-operations). The tests use local Workers, the coordinator, D1 migrations and R2. The provider, public edge and mailbox replies are controlled. No production change, live trial or hosted T076 rehearsal occurred. T071 still identifies the earlier release and cannot qualify these new modules.

### Release behavior before and after implementation

Run the following from the repository root with `pnpm exec vitest run` followed by the arguments shown. The first failure in each row is the observed gap against the stated requirement. The same cases are included in the passing suites.

| Requirement and arguments | Observed before the change | Observed after the change |
| --- | --- | --- |
| Resolve current profiles privately. `apps/api/tests/config.test.ts -t "release profiles"` | A request for a different deployment returned 404 instead of the required 409. | A matching operator read returned sender and recipient identifiers. A changed recipient was visible on a new read. Stale deployments, status credentials and unverified settings could not qualify. |
| Require explicit deployment and exclusive ownership. `scripts/tests/release-gate.test.ts apps/api/tests/release-promotion.test.ts -t "private promotion\|V1 deployment is explicit"` | The workflow had no V1 selector. Conflicting private claims returned 404 instead of 409. | Verification is the default. Only the final protected job has deployment authority. It checks the same approved pair and owner after interruption. |
| Admit a verified transition. `apps/api/tests/release-promotion.test.ts -t "protected activation"` | The valid block request returned 409 instead of 200. | Only the recorded action and token advanced the deployment. The Settings hold survived eviction and finish required confirmed openings on both hosts. |
| Check public reads. `scripts/tests/release-routing.test.ts scripts/tests/release-gate.test.ts scripts/tests/package-application.test.ts -t "V1 checks the actual\|promotion checks both\|offline V1 ZIP"` | Only the old bootstrap was checked. The provider versions, Home and V1 feed checks were incomplete. | The runner checked both Worker versions, Home and all three feeds. Corrupting the archived response stopped the check. An authenticated synthetic probe succeeded in both modes with zero mail and rejected a changed fixture address. |
| Keep the latest capture. `apps/api/tests/release-promotion.test.ts -t "interrupted recovery\|second delivery"` | Two cases stopped with an incomplete deployment after API rollback acknowledgement loss or a second delivery mismatch. | Restart reconciled the provider result. A second refusal required a fresh check on the recovered pair without another deployment. |
| Protect interrupted opening. `apps/api/tests/release-promotion.test.ts -t "before-hold\|lost opening request\|initial V1 delivery"` | The runner could strand a requested hold, leave internal admission open after confirmed denials or refuse the corrected first pair. | Confirmed reclosure drains work, seals a fresh point and permits the applicable recovery. Indeterminate edge results retain the Settings hold. |
| Preserve the migration boundary. `apps/api/tests/release-promotion.test.ts -t "initial cutover\|initial V1 delivery"` | Applying migrations 0001–0003 followed by 0004 returned 409 when verification interpreted the sealed 0003 backup as a V1 backup. | The original backup is checked against its capture schema. After possible admission, the new capture must be V1. A lost migration reply caused one migration only. |
| Fail closed on stale evidence. `apps/api/tests/release-promotion.test.ts scripts/tests/release-routing.test.ts -t "wrong-mode activation\|restarted upload\|V1 checks the actual"` | A wrong flag prevented safe rollback, a restarted upload missed a sender change and the purge omitted a feed. | The mismatched runtime stayed paused through rollback to verified off. Changed profiles stopped staging. V1 clearance covered all three feeds. |
| Keep repair separate from ordinary deployment. `apps/api/tests/release-promotion.test.ts scripts/tests/release-gate.test.ts -t "first cutover repair\|V1 deployment is explicit"` | No explicit repair choice existed. A repair attempt followed ordinary deployment and could start a new release. | Only a failed first cutover with a fresh V1 capture could restage the pinned API. Lost upload and deployment replies produced one repair version. The web version and migrated data stayed in place. |
| Validate the composite action. `scripts/tests/release-gate.test.ts -t "protected predecessor qualification"` | The step calling a reusable action also set a shell for a script. | The action now uses only the action invocation and its inputs. The release gate suite passed 44 tests. |

### Local release verification

The [promotion tests](../../apps/api/tests/release-promotion.test.ts) cover off to off, off to on, on to off and on to on with coordinator restarts. The existing [recovery tests](../../apps/api/tests/recovery-rehearsal.test.ts) also require a fresh authenticated read of an acknowledged edit, a single audit outcome and zero replayed mail. No recovery path here restores a pre-admission snapshot over later writes. First-cutover repair is limited to another version of the same approved API. A different build needs its own qualification.

The offline packages were built with the public CI fixture settings. Repeat with the [package commands](./quickstart.md#protected-release-preparation) in a fresh directory. These SHA-256 values identify local ZIPs only.

| Fixture | ZIP SHA-256 | Result |
| --- | --- | --- |
| Bounded 001 | `50ad73a6910b056890a9804c203d2b7b2b7b103a5c2f24413614ef8052a4403a` | 39 selected packaged controls passed with isolated storage. |
| V1 | `29089f685cf34529aa2b4c29546ab6b1d193e8c014343c0026bdd3317756fe60` | The downloaded-archive test passed both sharing modes, owner activity and zero delivery. |

The eight Chromium cases in the [predecessor walkthrough](./quickstart.md#protected-release-preparation) passed with one worker and no retries. They covered the retained Contact draft, delayed acceptance, rejection and lost reply, gallery isolation, upgrade and both editor builds. `pnpm e2e:isolation` passed. The opt-in `RI_VERIFY_DIAGNOSTIC=1` run of `scripts/tests/diagnostic-trial.test.ts` passed. Actionlint 1.7.12 accepted all three release workflows with its unknown Ubuntu 26.04 label warning excluded. The dependency gate passed with one low-severity entry in the full dependency inventory.

For `e2e/settings.spec.ts`, `e2e/security.spec.ts`, `e2e/accessibility.spec.ts` and `e2e/client-session.spec.ts` together, the exploratory five-worker run recorded 154 passes and one WebKit desktop failure. The two-share case observed zero synthetic messages instead of two. With the configured single worker all 24 WebKit desktop session cases passed. The separate one-worker run across five projects selected `two shares retain|suspension and reactivation|settings.spec.ts` and passed 29 of 30. All Settings cases passed. The WebKit desktop expiry case observed one message instead of three. Both failures occurred during development. The synthetic mailbox lives in Worker memory and a reload during edits can clear it. Neither failure is counted as a pass.

With the source unchanged, `pnpm exec playwright test e2e/client-session.spec.ts --project=webkit-desktop --workers=1 --retries=0 --repeat-each=2 -g "two shares retain|suspension and reactivation"` passed all six executions. The final 001 ZIP passed the archived Chromium case on Home and all three services. The selected legacy write and questionnaire suites passed 45 and four tests respectively.

The final focused run used `pnpm exec playwright test e2e/client-session.spec.ts e2e/settings.spec.ts --workers=1 --retries=0 -g "two shares retain|suspension and reactivation|changing a verified sender|Settings hold"`. All 25 cases passed across Chromium desktop and mobile, Firefox desktop and WebKit desktop and mobile. The cases checked independent summaries, suspension and reactivation before and at the code deadline, the sender gate and retry after a refused Settings edit. `pnpm security:artifacts` found zero blocked files after the passing and failed runs. These results cover the selected release cases. The entire T069 matrix still requires its own run.

The final `pnpm check` with `RI_GET_PROFILE=release` passed formatting, lint, type checks, 1,203 tests across 97 files and the production builds. Only the separate opt-in diagnostic was skipped. An earlier run failed the two interrupted rollback cases described above. The repository privacy scan checked 726 files with zero blocks. `pnpm exec tsx scripts/prepare-release.ts preflight` refused both modes of `promote` and the enabled `activate-sharing` operation at the actual open 001 T001 gate. These local checks leave the hosted CI run, physical devices, owner decisions, participant sessions and protected release rehearsals outstanding.

## December 15 hosted refresh

Recorded December 15, 2026 Eastern time. The [public branding workflow](https://github.com/sg921216/radiant_images/actions/runs/49691308691)
published only the homepage refresh. The [001 record](../001-radiant-images-website/acceptance.md#december-15-public-refresh-and-scheduled-health)
covers the approved text and artwork, unchanged privacy HTML, public accessibility checks
and scheduled Gmail health. The application and API hostnames remained on the protected
tester. The production API and trial deployment were unchanged. The trial API reported
live sending disabled. No client mail, reviewer message or new verification request was sent.

### Owner confirmation and participant evidence

- **T070.** The owner reports that Rebekah approves the current final copy and use of
  the sample photos for now. This covers the current selection. Retain per-photo and
  applicable guardian permission records before public portrait use. Historical exposure
  review remains open. No additional portraits were published.
- **T072.** The owner will update the review status after hearing back from Google.
  The latest homepage changes left the December 3 privacy wording about client-requested
  codes unchanged. Notification to the reviewer remains unconfirmed.
  See the [draft and owner checklist](../../002-brief.md#follow-up-for-rebekah).
- **T075 / SC-004.** The owner clarified on December 15 that testing to date was
  synthetic. This supersedes the earlier interpretation that a human walkthrough had
  been verified. The [December 29–30 guided practice](#t075--facilitated-session-setup)
  is complete. Rebekah’s unassisted walkthrough still needs the tested versions,
  timings for each edit and a separate visitor observation on the participant build.
- **T071 / SC-002.** The owner confirms ten verified synthetic examples. The [closed
  ten-delivery run](#t071--fresh-inquiry-cohort-december-15) has ten matching receipts
  on `ri-45d6553346fb` in 5.691–7.961 seconds. No additional deliveries were counted.
- **T075 / SC-003.** The previous automated smoke recorded zero human starters.
  The [participant worksheet](participant-check.md#first-time-visitors) records the
  December 30, 2026 UTC desktop session on the [original Checkpoint B pair](#t075-private-deployment).
  Desktop 1 used API `1a831f1e-14d1-4184-b8ce-25f9aaa363ca` with zero successes
  from one starter. Desktop 2 through Desktop 6 used the [December 30 refresh](#t075-december-30-private-refresh)
  with API `be9672d6-2c82-488b-9c7b-d404bbbd2f3a` and five unaided first-press
  successes from five starters. All six used web `24c755cd-bd77-4a16-9d63-4933bb4edc0e`
  and the launcher confirmed matching versions on each exit.
  Count every first-time starter, including anyone who stops. On the same tested pair,
  require at least five starters in each device group and at least 90% unaided success
  on the first submission across both groups. Record only date, versions and totals.

| Visitor group | Starters | Unaided first-submit successes | Rate |
| --- | --- | --- | --- |
| Mobile | 0 | 0 | Unmeasured |
| Desktop | 6 | 5 | 83.3% |
| Combined | 6 | 5 | 83.3% |

Desktop and combined totals include zero assisted attempts, zero withdrawals before
submission and one first-press verification failure. Five acceptances were visible
within four minutes. Desktop 1's receipt remains unknown. These totals span two
API versions. On the refreshed pair, five of five desktop starters succeeded (100%).
Five first-time mobile visitors are still needed on this build. Retain every starter
and exclude all automated and practice submissions.

The T070 Pixieset checks cover delivery of client photographs. Session details and
verification codes in Radiant Images have separate acceptance checks.

| T070 Pixieset client delivery check | Observed result |
| --- | --- |
| Gallery passwords | Unverified |
| Download controls | Unverified |
| Favorites | Unverified |
| Gallery expiry | Unverified |
| Exclusion from search indexing | Unverified |

### T075 private deployment

The `qa1127` build used the feature workspace based on `78d70ce76c61a112df64cf3c4c72345a8832d093`
including the local mail guard. Each Worker serves 100% privately. Cloudflare's active
module downloads matched the dry-run module bytes. The previous versions are recorded
in the [earlier deployment](#t075--private-checkpoint-b-deployment-december-3-utc).

| Worker | Active version | SHA-256 of deployed module |
| --- | --- | --- |
| Web | `24c755cd-bd77-4a16-9d63-4933bb4edc0e` | `1291275e05338e32a5fbb0c17ee2eef35e6db4a1b3cabd88ddb66ae5d706e6ee` |
| API | `1a831f1e-14d1-4184-b8ce-25f9aaa363ca` | `b1bb5746668b94a0a758830b40c809b91d7eaaf922edd8590cb202950cad1c88` |

The 71-file static inventory had SHA-256 `b79ee0de4750f971ee31cfa755b8de5deb62ec5bdc4789f85433336584840dbf`
over sorted relative POSIX path, tab, file SHA-256 and LF records. All 61 directly served
static files matched by hash. The deployed header configuration matched the generated
headers. The linked Workers retained all 18 API and four web bindings, including the
synthetic mailbox, isolated storage and sharing enabled. No routes, domains, previews,
workers.dev endpoints or schedules were enabled on this pair. The database listed
the four expected migrations through `0004_radiant_v1.sql`.

Through private service bindings, all eight marketing documents and the V1 bootstrap
returned 200. The documents had the expected headings, canonical URLs and publication
data. Admin and invalid questionnaire and session links returned the application shell
with no-store, noindex, nofollow and no-referrer. Anonymous access to owner content
returned 401. At 2026-12-16 01:19:19 UTC the
Chromium 159.0.8154.6 synthetic owner check completed. A separate anonymous visitor
saw the saved service area after 23.609 seconds and the restoration after 25.079
seconds, both within 60 seconds. The reloaded editor and database matched the
original fixture, the temporary grant was cleaned up and logout returned 204.
This automated check adds zero human participants.

### V1 package checks and launch status

The [offline packaging steps](quickstart.md#preparing-a-single-v1-package-for-private-verification)
produced the following local review package. It has no deployment or approval status.

| Input | SHA-256 |
| --- | --- |
| ZIP | `52fe561652a46a6c91da8c7faabe22133d9e05738fea1d581b3b4de6302f5772` |
| API manifest | `85d915db4204400a50f1ed3a49ddb5eaf36dedfdac2d3942a59dd21e1d5cc3e6` |
| Web manifest | `482d7f6e5cf72c09006d9d41fce758e5af71edb006eb534a503cd41799d2bce2` |
| Asset manifest | `e38c35e7e5580d8d33615fb739f012a09d2b4a207af69f64b7a147fba9a79ec2` |

- T065 and T074. Before implementation, `pnpm exec vitest run scripts/tests/release-config.test.ts apps/api/tests/providers.test.ts -t "private qualification|private candidate cannot"`
  selected source files instead of pinned modules and accepted a mock provider send
  on the private candidate. The isolation case also accepted reserved resources.
  The same checks now use verified artifacts, reject the reserved targets and suppress
  live delivery outside the explicitly enabled trial when a trial target is present.
- `pnpm exec vitest run scripts/tests/package-application.test.ts` initially found
  the predecessor package missing the V1 entry points, renderer and Portfolio.
  Subsequent failing cases accepted mismatched browser origins and returned 503 on
  the mode check. The final package passed both modes, Portfolio and owner sharing
  probes in an isolated Wrangler harness. All six no-bundle dry runs for the dormant
  trial, candidate-on and candidate-off matched the pinned Worker modules with the
  same 71 assets. A separate rebuild after integrating the public homepage changes
  reproduced the full ZIP and all three manifests. Deployed T074 observations must follow T075.
- The API, web and asset manifests all differ from T071's closed trial. Qualify the
  final immutable package in a fresh protected run before promotion. The previous
  receipt evidence remains attached to its original candidate.
- T069. The bounded 001 fixture passed 39 selected packaged recovery tests, 45
  legacy-write cases, four legacy-questionnaire cases and the Chromium portrait
  withdrawal test. Worker isolation and the opt-in diagnostic trial also passed.
  The dependency gate reported zero production advisories and one low-severity
  development finding.
- `RI_GET_PROFILE=release pnpm check` passed formatting, lint, types, 1,160 tests
  in 96 files and all production builds. The skipped opt-in diagnostic passed
  separately with `RI_VERIFY_DIAGNOSTIC=1`. The first browser run hit Firefox
  `NS_BINDING_ABORTED` twice when reloading the session fallback before the route
  mounted. The test now waits for the session heading on both loads and still
  checks all response headers and absence of a canonical link. Two runs per
  configured project passed all ten attempts without retries.
- Across the two release-profile browser runs, the two completed Chromium projects
  contributed 240 passes and eight skips. The full Firefox desktop, WebKit desktop
  and WebKit mobile rerun contributed 351 passes and 21 skips, with no retries needed.
  The combined 620 cases include 591 passes and 29 configured skips. Performance
  cases run once in Chromium desktop, and the diagnostic runs separately. Artifact
  privacy checks blocked zero files in both runs. Physical devices, previous browser
  versions, screen-reader checks and deployed performance measurements remain open.
- Both V1 promotion modes and the bounded predecessor gate stopped at open 001
  T001. The public app and API hostnames still point to the private tester.
  The inventories show 57 of 67 completed 001 tasks and 70 of 80 completed 002
  tasks. T065a/b/g–k, T067–T070, T072–T076 and the ten inherited gates remain.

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
| T065a | Gate evaluation | Local qualification and refusal checks passed. Protected upload and serving history remain open. | Open |
| T065b | Release ownership and private-by-default configuration | [Private ownership, interruption and reclosure](#bounded-001-publication-and-package-checks) passed locally. Both deployed host bindings still point to the tester. | Open |
| T065c | Scheduled pause and resume | Both schemas and the packaged predecessor, including interrupted first installation. See the December 15 first-install results below. | Passed locally |
| T065d | Ordinary writes, capture hold and interrupted saves | Both schemas and the packaged predecessor, see December 15 recovery checks below | Passed locally |
| T065e | Interrupted scheduled runs | Both schemas and the packaged predecessor, see December 15 recovery checks below | Passed locally |
| T065f | Description preflight | Local promotion and recovery checks on the serving archive. See the December 15 results below. | Passed locally |
| T065g | Promoting with sharing off | [Off checks, initial migration, reclosure, fresh capture and repair](#december-16-protected-v1-release-checks). T076g retains the hosted rehearsal. | Passed locally |
| T065h | Activating sharing | [Protected activation, sender checks and rollback to verified off](#december-16-protected-v1-release-checks). T072, T073 and T076h remain open. | Passed locally |
| T065i | Signing-key retirement | [Protected rotation and rollback](#protected-rotation-and-rollback) passed with local Workers and controlled provider replies. T076i retains the hosted check. | Passed locally |
| T065j | Updating an enabled release | [Enabled deployment and rollback](#december-16-protected-v1-release-checks) repeated both delivery checks for the serving pair. T076j remains open. | Passed locally |
| T065k | Predecessor and rollback builds | [Packaged recovery and browser checks](#bounded-001-publication-and-package-checks) passed on the offline fixture. The protected package still needs qualification. | Open |
| T076a | Gate evaluation | Rehearsal target, build IDs and observed outcome | Open |
| T076b | Release ownership | Rehearsal target, build IDs and observed outcome | Open |
| T076c | Scheduled pause and resume | Rehearsal target, build IDs and observed outcome | Open |
| T076d | Ordinary writes, capture hold and interrupted saves | Rehearsal target, build IDs and observed outcome | Open |
| T076e | Interrupted scheduled runs | Rehearsal target, build IDs and observed outcome | Open |
| T076f | Description preflight | Rehearsal target, build IDs and observed outcome | Open |
| T076g | Promoting with sharing off | Rehearsal target, build IDs and observed outcome | Open |
| T076h | Activating sharing | Rehearsal target, build IDs and observed outcome | Open |
| T076i | Signing-key retirement | Rehearsal target, recovered web/API digests and version IDs, approved generation and retired proofs’ refusal. Record the observed send count change for each control. Expect zero for open/revoke and one synthetic delivery with a verified summary for the separate verification control. | Open |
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

### T004 recovery regression coverage

Ran `pnpm exec vitest run apps/api/tests/operations.test.ts apps/api/tests/recovery-rehearsal.test.ts scripts/tests/operations-monitor.test.ts -t '^(?!.*invalidates all pre-restore edit tokens)' --reporter=dot` against the 001 foundation. The local D1/R2 run had 31 passing and 26 failing cases. It excluded the two matched-value draft tests scheduled for T016.

| Case | Required result | Observed on 001 |
|---|---|---|
| Portrait withdrawal | After restoring either a real 001 backup on migrations 0001–0003 or an independent v1 envelope, only the approved portrait and its three original derivative responses survive. | Both v1 paths restored the withdrawn gallery row. Its full, card and thumb reads changed from 404 before restore to 200 afterward. The approved control matched all three fixture byte sequences and their cache headers. The unversioned feed returned both photos. The bounded feed returned 404. |
| Interrupted publication recovery | A retry uses the pinned approvals. An empty or lost approval set exposes no photos. A v2 restore also checks the exact approved wording and attribution and clears the withdrawn hero. | The failed import kept ingress closed. After loading the recovery module again, 001 restored both photos, including in the empty-set case. No pinned photo approval record was found. The v2 cases stopped at version validation. [Synthetic publication fixture, revision 1](../../e2e/fixtures/recovered-publication.json) |
| Accepted mail awaiting repair | An accepted issuance appears once in backup and restored history at its original time. An uncertain issuance produces no history. Conflicting evidence fails the backup. | The v1 writer omitted both confirmed fixture receipts, including with concurrent maintenance. The surviving client had zero restored rows for that issuance. The scheduled backup succeeded with conflicting evidence. The identical-row control awaits a writer that materializes accepted history. |
| Questionnaire reconciliation | Preserve the later submission exactly once, retain the confirmed pending deadline and expire an unconfirmed invitation at closure. | The v1 R2 restore accepted both a repeat submission and a submission for the unconfirmed invite (201). Local simulation of native bookmark recovery also returned the previously submitted invite as pending. A second native reconciliation returned 500. |
| Backup capacity | Alert on an individual envelope at 12 MiB, allow 16 MiB, then fail safely one byte above the limit. | The monitor reported healthy at 12 MiB and 16 MiB. The below-threshold control passed. The actual writer verified a 16 MiB envelope. At 16 MiB + 1 the scheduled backup failed, recorded a sanitized failure and preserved the verified object's ETag and the backup inventory. |

The v1 checksum control passed. The v2 checksum case awaits version support. T016 runs the two authored pre-restore draft tests after both readers and guarded owner writes work. They check all eleven publication tokens, the client revision, stale writes with fresh owner authentication, success-audit counts and reviewed writes.

### T005 contract and performance inventory

Ran `pnpm exec vitest run scripts/tests/contract-declarations.test.ts scripts/tests/contracts.test.ts scripts/tests/v1-contract.test.ts --reporter=dot`. Of 182 cases, 145 passed and 37 failed on the foundation baseline.

- The performance runner selected the same 13 historical GET templates for every profile. Foundation requires 17, US1 requires 18, and release requires 21, with four concrete copy pages for one template. The runner accepted an unknown profile, a candidate missing an inherited GET and an unassigned new GET.
- Removing a 412 or 428 declaration from any of the eight editorial PUT templates passed the old declaration check. So did removing the 409 from any of the three client PUTs. The harness caught missing owner denials, private response headers, retry headers and mismatched provider outcomes.
- The 0.3.0 wire contract accepted the valid expanded bootstrap and ID-based client forms. The shared 001 readers rejected those positive controls. The six-field reader and wire contract rejected delivery settings in a public config. The independent 0.3.0 schema checks for normalized inquiries, gallery bounds, lists, prices, strong tags and site-section tags passed.

T010 owns phase selection and declarations. T011 owns the ID-based shared readers. The performance test now calls the same historical selection function exercised by this regression suite.

### T006 publication and owner-edit regressions

Ran `pnpm exec vitest run apps/api/tests/content.test.ts apps/api/tests/clients.test.ts apps/api/tests/gallery.test.ts apps/api/tests/pricing.test.ts apps/api/tests/public.test.ts apps/api/tests/middleware.test.ts apps/web/tests/content.test.tsx apps/web/tests/pricing.test.tsx apps/web/tests/clients.test.tsx packages/shared/tests/categories.test.ts --reporter=dot`. The 001 baseline produced 55 failing and 48 passing cases.

| Area | Expected behavior and observed baseline |
|---|---|
| Owner edits | Each of pricing, FAQ and four copy pages must refuse an authorized untagged save with 428 and a stale save with 412. Both requests returned 200 on all six sections. The owner page reads returned 404, including for the unsupported key that requires a field-specific 400. The duplicate pricing position regression passed. |
| Owner drafts | The component tests simulate a lost reply and a stale reply after a competing save. The 001 editors omitted the reviewed tag and did not read back the winner. The client editor submitted a refreshed form without its original revision. The API accepted an old full-client PUT after a newer edit. |
| Categories and publication | The client create endpoint rejected a valid session type ID, and the 001 reader did not return a nullable category ID on a General image. The new bootstrap paths returned 404. The race, category rename and withdrawal cases must run again after the 0004 schema and V1 reads are available. |
| Browser pricing | Ran `pnpm exec playwright test e2e/pricing.spec.ts --grep 'an ID-free owner' --project chromium-desktop` in an isolated checkout with captures disabled. After sign-in, browser JavaScript could not read a tag from the real pricing GET. The ID-free PUT, web publication, print and downloaded PDF checks follow that assertion at T015. A standalone generation check confirmed that the shipped PDF includes its revision in the document subject. |

Full workspace type checking passed. Once the 412 and 428 responses exist, the same tests check the event for each refusal against its HTTP request ID. They also verify the unchanged publication and edit tag, zero success audits and absence of submitted values from the event.

### T007 and T008 local privacy, routing and isolation baselines

Ran `pnpm exec vitest run scripts/tests/web-worker.test.ts scripts/tests/private-browser.test.ts scripts/tests/release-config.test.ts scripts/tests/sanitize-test-output.test.ts scripts/tests/privacy-gates.test.ts apps/api/tests/e2e-adapter.test.ts packages/shared/tests/workflow.test.ts --reporter=dot`. The 001 baseline returned 25 passes and 42 failures. All records and provider responses were synthetic.

| Behavior | Observation |
|---|---|
| Private diagnostics and stored messages | The diagnostic redactor retained session, grant, code, contact and inquiry fixture values. The archive scanner skipped an extensionless resource. Expanded private links reached the stub mailbox and sent history. The writer and reader both admitted a session URL in historical mail. |
| Worker isolation | Selected `e2e/worker-isolation.spec.ts` with `RI_STACK_ISOLATION=1` in Chromium using a disposable checkout and a configuration without global web servers. Fresh application stacks received independent loopback origins and working directories. The inherited launcher did not serve the assigned origins. The readiness assertion failed before seeding. T017 supplies the per-worker launcher and T019 verifies the two post-reset reads. |
| Diagnostic retry | Ran `pnpm exec vitest run scripts/tests/diagnostic-trial.test.ts` with `RI_VERIFY_DIAGNOSTIC=1` in a disposable checkout. The original attempt and its one retry both failed at the controlled questionnaire assertion. The baseline produced zero trace archives and zero failure screenshots. Its artifact command returned success despite missing evidence. The outer test failed on the missing retry archive. The unit controls also found that unreadable and unsafe artifacts were retained. T019 must verify the pinned Trace Viewer and the mask over the real form field. |
| Private and public web routing | Desktop Chromium requested the original routes, the eighth prerender, the private shell and their aliases. The Portfolio and private document requests returned 404. Some named document paths redirected to a trailing slash. The gateway served assets directly for canonical marketing routes. Both local and generated production Worker-first lists omitted the new routes. Run `pnpm exec playwright test e2e/seo.spec.ts --project chromium-desktop --workers 1` against a loopback build. |
| Rehearsal mail and clocks | The fallback mail runtime attempted the mock provider five times and the tester received no message. No external request left the test. After replacing the fixture API and restarting its runner, the 001 runtime returned the advancing wall clock instead of the fixed 2031 instant. At code and grant deadline equality, both still appeared valid. Missing run state did not fail closed. Reproduce with `pnpm exec vitest run scripts/tests/private-browser.test.ts -t 'fixed proof clock\|fixture clock controls\|rehearsal delivery requires'`. |

### T009 foundation baseline

The complete baseline command `pnpm exec vitest run -t '^(?!.*invalidates all pre-restore edit tokens)' --reporter=dot` reported 474 passing, 164 failing and three skipped tests. The failures match the targeted groups above: four migration, 26 recovery and monitoring, 37 contract, 55 publication and owner editing, and 42 privacy and routing. The two restore-revision cases run at T016. The opt-in diagnostic trial ran independently against Chromium and failed for the missing trace as recorded above. Workspace type checking, lint and the source privacy gate passed.

Before switching the contract consumers, `pnpm exec vitest run scripts/tests/v1-contract.test.ts -t 'validates the strong ETag on an owner FAQ response' --reporter=dot` passed. The helper accepted the strong header and rejected both the missing and weak header.

### T010 contract consumers

The Worker test adapter, declaration tests, response tests and browser performance sampler now use 0.3.0. The GET profile still derives its 13 inherited templates from the historical document. The foundation, US1 and release sets contain 17, 18 and 21 templates respectively. Every set exercises four copy page keys. A new check for successful requests first demonstrated that malformed code-request JSON and a missing conditional header passed the old validator. The same checks now reject both inputs.

`pnpm exec vitest run scripts/tests/contracts.test.ts scripts/tests/contract-declarations.test.ts --reporter=dot` passed all 51 tests. The focused run including the strong owner FAQ header passed all 46 selected cases. `pnpm exec playwright test e2e/performance.spec.ts --list --project chromium-desktop` discovered the sampler. Its latency measurements on migrated fixtures are scheduled for T019. Workspace type checking and lint passed.

### T011 shared category and editor readers

The shared bootstrap and client readers initially failed eleven candidate-contract cases. The shared owner/public category-list test also rejected valid input, and the original inquiry validator rejected offered type IDs. After the reader changes, `pnpm exec vitest run scripts/tests/v1-contract.test.ts packages/shared/tests/categories.test.ts -t '^(?!.*template uses)' --reporter=dot` passed 134 cases. The separate template substitution case belongs to T014. The historical six-field reader remains in the predecessor path. The API and editors still running on the 001 schema explicitly use its client reader until T014.

### T012 populated D1 migration

All four cases in `pnpm exec vitest run apps/api/tests/migration.test.ts --reporter=dot` failed on the three-migration baseline and passed with 0004. The local D1 trial preserved four ordered photos, three clients, related email, answers, invitations, checklist state and R2 keys. General became null. The three fixed service IDs matched the shared mapping. The singleton had eleven distinct fresh revision values. Both unmapped-value fixtures and the injected late failure rolled back, and the clean retry applied the journal entry once.

An independent in-memory SQLite application of 0001–0004 matched the Drizzle snapshot’s 31 tables, their columns and declared indexes. Foreign-key inspection returned no violations. These results cover local data only.

### T013 seed and reset checkpoint — open

Ran `pnpm exec vitest run apps/api/tests/e2e-adapter.test.ts -t 'browser reset seeds|reset removes custom|performance content uses' --reporter=dot` on migrated local D1/R2. Before the fixture update, reset retained the fourth category and a client insert referenced the removed column. After the update, both reset cases passed, including removal of custom publication data and fresh edit tags. The performance case now reaches questionnaire invitation creation, where the application’s existing client reader still requests `clients.shoot_type`. D1 returned `no such column: shoot_type`. T014 owns conversion of that reader to `session_type_id` and the current category name. The non-parallel T013 checkpoint remains open.

At this checkpoint the three contract suites and the populated D1 migration suite passed all 188 tests together. Formatting, lint, workspace type checking, the source privacy scan and the local production build also passed. These checks do not close the T013 integration failure.

### T013 seed and reset checkpoint — passed

The performance fixture reproduced the missing client column during real questionnaire creation. After switching the shared reader to the category join, the fixture completed and the final public bootstrap request exposed a second stale gallery query. The unversioned route now serves its specified empty gallery. Reran `pnpm exec vitest run apps/api/tests/e2e-adapter.test.ts -t 'browser reset seeds|reset removes custom|performance content uses' --reporter=dot`: all three passed on migrated D1/R2, including 200 clients, nine packages, an active banner, the ten-question snapshot and the real public response.

### T014 category assignments and client edits

Ran `pnpm exec vitest run apps/api/tests/{clients,gallery,inquiries,public,questionnaire,migration}.test.ts apps/web/tests/{clients,gallery,inquiry}.test.tsx apps/web/tests/bootstrapScript.test.ts packages/shared/tests/categories.test.ts --reporter=dot` (individual file arguments on Windows). All 114 cases passed. The 21 shared input fixtures ran against both the real POST and PUT. Refused inputs preserved the records and success audits. The editor kept its original revision and unsaved notes through a checklist refresh and displayed the winning record after a 409. Renamed and withdrawn assignments kept their IDs and existing email history retained its sent wording. Restored the 60-image database trigger during the 0004 shadow-table swap and verified the concurrent upload limit. Workspace type checking and lint passed.

### T015 refusal audit baseline

After implementing the HTTP preconditions and before adding refusal logging, `pnpm exec vitest run apps/api/tests/content.test.ts -t 'records one redacted outcome' --reporter=dot` reached all twelve 412/428 event-count assertions. Each returned the expected status and code and recorded zero events for its request ID. The expected count was one.

### T015 publication and editor checkpoint

All 187 cases passed in the focused API content, pricing and middleware suites, web content and pricing suites and V1 contract suite. Pricing, FAQ and the four pages each recorded exactly one sanitized error for an authorized stale or untagged write. Two simultaneous pricing writes with the same tag produced one publication and one 412. The public projection tests passed on all three paths, including both orderings of a simultaneous hero change in a single D1 read batch.

Ran the three desktop Chromium cases matching `cross-origin owner edits|an ID-free owner` in `e2e/pricing.spec.ts` against separate loopback origins with a fresh run-specific migrated D1/R2 directory and private captures disabled. All three passed, including browser-visible ETags, conditional save and stale retry, service pricing, print and the downloaded PDF revision. The web production build, API dry-run build, workspace type check and source privacy scan passed. Repeated all three T013 checks after the versioned bootstrap changes; all passed.

### T016 recovery compatibility checkpoint

Updated the local operations fixtures to use the migrated client and gallery columns. Ran `pnpm exec vitest run apps/api/tests/operations.test.ts -t 'restores an independently written|a backup during pending repair' --reporter=dot` on disposable migrated storage. All three selected checks failed. The previously passing eligible v1 control now fails with `backup_columns_invalid` because the reader validates its legacy client fields against the post-0004 Drizzle columns. A valid v2 copy still fails the version discriminator, which requires 1. A backup taken after confirmed mail acceptance and before history repair was labeled v1 and contained zero history rows for the two confirmed issuances. T016 remains open. No production restore or deployment was run.

### T016 version compatibility and pre-reconciliation results

After validating against the source version and converting v1, all 14 cases matching `restores an independently written|refuses .* in v` in the operations suite passed on migrated D1. Both valid envelopes restored at the last eligible millisecond and were refused at day 28.

Ran the recovery-rehearsal suite with `-t 'pre-restore edit tokens|last accepted questionnaire|respects the'` before revision renewal and recovery reconciliation. A v2 restore reused stored revisions. Both obsolete writes returned 200 under fresh owner authentication and added two success audits. The v1 conversion already generated fresh revisions and passed that control. The v2 withdrawal fixture restored both photos and served the withdrawn full derivative with 200. A previously submitted questionnaire became pending on both formats after restore and retry.

### T016 local recovery qualification

All 67 cases passed across the API operations, recovery-rehearsal and operations-monitor suites and the script recovery-config and operations-monitor suites. The workspace type check passed. Both eligible input formats preserved the public price revision, renewed all eleven publication tokens and each surviving client revision, and refused obsolete pricing and client edits with 412 and 409. The refusals left the saved values and success-audit count intact. Reviewed edits with fresh revisions succeeded.

On migrated D1, the restored publication contained the approved photo and eligible testimonial. Withdrawn photos, changed quote text and changed attribution stayed excluded. Both envelope formats preserved a later questionnaire submission on retry. Accepted verification history was deduplicated across simultaneous repair and capture. Contradictory history and an oversized envelope each preserved the previous recovery copy. A simulated cleanup outage on days 30 and 31 preserved both the expired object and its deletion receipt through retry.

On a disposable 0001–0003 database, the private rehearsal Worker restored a v1 R2 copy and reconciled rows representing a native bookmark. Both six-field projections passed the strict reader. The archived gallery was empty. The qualified feed retained the approved photo, order and tag. All three approved derivatives returned the fixture bytes and all three withdrawn derivatives returned 404. The bookmark trial also recovered missing approved bytes from private storage. Old-schema questionnaire cases passed for R2, a simulated bookmark and a private-only recovery with the same cutoff on retry. The provider received zero recovery sends. The separate remote Time Travel and edge-cache trials belong to T066 and T076l.

### T017 local mail and diagnostic checkpoint

The expanded-link test initially returned 201 and added one synthetic delivery and one history row. Both the mail endpoint and backup writer now reject literal or expanded private session links. Corrected the independently constructed v1 refusal fixture to include its original nullable template association, so it tests the sensitive-history check against a valid manifest. All 34 cases across the workflow, local adapter, redactor and artifact-gate suites passed, including the three T013 reset and performance checks. A wider run across six affected suites passed 104 tests. The workspace type check and source privacy scan passed.

Ran the controlled Chromium retry with `RI_VERIFY_DIAGNOSTIC=1`. Both attempts reached the named questionnaire assertion. The first report retained the synthetic answer in a browser action title. Suppressing runtime browser action titles removed it. The final trial passed the artifact scan, found the separate screenshot and verified the field mask pixel. The pinned Trace Viewer opened the trace and selected “Review questionnaire delivery status”. It timed out waiting for the named assertion detail after selection. A separate read of the opened viewer found zero matches for that detail. T017 stays open at this non-parallel checkpoint. The two-stack isolation and private rehearsal mail/clock work also remain open.

The final trial ran in a disposable directory with local D1 and R2. One earlier rerun used the repository’s default local synthetic bindings and regenerated its ignored Playwright outputs.

### T017 completed on local Workers and desktop Chromium

The three T013 reset and performance cases passed again on migration 0004, including creation of the questionnaire. The client reader joins the stored session type to its category.

The diagnostic retry reached the named questionnaire assertion on both attempts. Expanding its parent in the pinned Trace Viewer exposed the assertion in the Errors panel. The artifact scan passed, and the screenshot’s mask covered the actual field. A subsequent retry stopped during Worker startup with SQLite reporting a locked database. After giving the API and web processes separate persistence directories and each stack a private Wrangler registry, two independent controlled Chromium runs passed the complete evidence check.

The dedicated isolation test passed with two real application stacks. After the peer reset and again after its shutdown, the surviving browser read its own API, displayed its own portrait and retained its client, image bytes, clock and single message. Each browser received a CSP permitting only its own API of the two. The synthetic sharing-off fixture and the two migrated Settings inquiry inputs passed. Six focused suites covering private links, artifacts, fixtures, settings and the service binding passed 39 tests. The four T008 rehearsal boundary checks also passed. Type checking, lint and the source privacy scan passed.

The local rehearsal API sent through its private mailbox with no Gmail credentials. The unsubscribed send failed, a subscribed send reached the tester once, and a subsequent send failed. An unbound API refused requests. Only the tester could set the run’s proof clock. R2 preserved the instant after mailbox eviction. Separate target and run values stayed isolated. For both the fifteen-minute code and thirty-day grant, the last millisecond before expiry remained valid and equality was expired. Generated production API configuration selected the normal entry point and excluded rehearsal bindings. The deployed bookmark and deadline trials remain scheduled under their release tasks.

### T018 marketing documents and private fallback

Before the routing change, the web Worker, private gateway and generated release configuration suites reported 15 failures and 19 passes. All 34 cases then passed. The private gateway enforces its origin checks before forwarding canonical documents and aliases to the same Worker as the production configuration. Static media remains on the asset path.

Three desktop Chromium tests passed against a fresh loopback build. Each of the eight marketing documents had a heading, canonical URL and sitemap entry. GET and HEAD redirected every known document alias to its canonical path in one hop and preserved the query. Direct and reloaded session documents returned the private fallback with no-store, no-referrer and noindex. The production configuration and local Wrangler project both reserve the exact document and private paths. Workspace type checking, lint and the source privacy scan passed.

### T019 foundation verification

The production build passed locally, including the Worker dry run. The first full Vitest run reported 679 passes, four failures and one opt-in skip. Two database tests inserted the former client and gallery columns. Two application tests supplied a six-field bootstrap to the current V1 consumer. Updating those fixtures to the migrated inputs made all ten tests in the affected suites pass. The full rerun passed 683 cases with one opt-in diagnostic skipped. The isolated diagnostic then passed independently, including two controlled assertion failures, the readable retry trace, the screenshot mask and the artifact scan. The populated migration and both recovery formats passed in the full run. The T012 and T016 entries above record the migration counts and recovery outcomes.

**Browser isolation.** Each observed port below was on HTTP loopback at 127.0.0.1. The pairs are web → API. On both independent runs Chromium observed each stack’s own publication and CSP. After the first stack reset, the second fetched and rendered its own Portfolio. After shutting down the first stack, the second repeated that read and still had the original client, portrait bytes, one mail and fixed clock.

| Run | First browser | Second browser | After peer reset | After peer shutdown |
| --- | --- | --- | --- | --- |
| 1 | 51224 → 51223 | 51260 → 51259 | 51260 → 51259 | 51260 → 51259 |
| 2 | 56523 → 56522 | 52145 → 52144 | 52145 → 52144 | 52145 → 52144 |
| Controlled first attempt | 52333 → 52332 | 49555 → 49554 | 49555 → 49554 | 49555 → 49554 |
| Controlled retry | 49735 → 49734 | 49770 → 49769 | 49770 → 49769 | 49770 → 49769 |

The first two `pnpm e2e:isolation` runs each passed independently. With `RI_ISOLATION_RETRY=1` and `--retries=1`, the controlled first attempt failed after both survivor observations. Its retry completed the entire scenario with fresh stacks. The normal failure-on-flakiness setting returned a failing process status for that controlled run.

**Foundation GET performance.** `RI_GET_PROFILE=foundation`, desktop Chromium, local migrated API, 200 synthetic clients and 60 checked image fixtures. Every route passed its declared response contract through 10 warm-ups and 100 measured requests at concurrency five. Nearest-rank p95 was below 500 ms on all 20 routes.

| GET | p95 (ms) | GET | p95 (ms) |
| --- | ---: | --- | ---: |
| /public/bootstrap | 29.6 | /admin/checklist | 39.4 |
| /pricing | 29.8 | /admin/questionnaire | 43.3 |
| /auth/session | 32.2 | /questionnaire/{token} | 38.3 |
| /admin/gallery | 37.5 | /public/001/bootstrap | 53.1 |
| /admin/banners | 47.3 | /public/v1/bootstrap | 44.0 |
| /admin/pricing | 39.3 | /admin/faq | 45.5 |
| /admin/config | 42.7 | /admin/pages/about | 54.0 |
| /admin/clients | 58.9 | /admin/pages/maternity | 57.7 |
| /admin/clients/{id} | 43.5 | /admin/pages/newborn | 70.0 |
| /admin/templates | 48.0 | /admin/pages/family | 51.1 |

**001-schema restore artifact for T066.** Source revision `e8d1feb685a41e0c0313a7f691b73354088b0f03`. Built from an export of that revision with the workspace’s pinned dependencies and Wrangler 4.162.0. In the export, prepare a local fixture configuration with `pnpm exec tsx scripts/cloudflare-recovery-rehearsal/prepare.ts 20261126-000019 00000000-0000-4000-8000-000000000019 00000000000000000000000000000000`, then run `pnpm exec wrangler deploy --dry-run --config .wrangler/recovery-rehearsal/wrangler.jsonc --outdir <absolute-bundle-directory>`. The retained module for T066 is `.wrangler/t019-restore/e8d1feb685a4/bundle/worker.js`, SHA-256 `8bd86115d9b7e4d57087afb4294deb9d0d8f0e0a66289cf07a256eee7ed7a6d6`. The recovery suite used this built module as the rehearsal entry point. All eleven portrait-permission cases passed on local D1/R2, including 001 withdrawal on both R2 and simulated bookmark restore, an empty approved set and unavailable permission data after interruption.

**Browser regressions and diagnostics.** The first gallery run timed out selecting a legacy option value. Both desktop gallery cases passed after choosing the displayed category and sending category IDs in the bulk fixture. The Contact outage test then failed on both attempts because it intercepted the archived bootstrap. Its interception and the banner outage control now address the V1 bootstrap used by the browser.

The artifact gate discarded four files from that failed matrix. A separate synthetic failure reproduced two sources of retained text. The reporter assumed the default output directory when scrubbing attachments, and the HTML reporter reread the test source for its step snippet and error code frame. The custom-output reproduction passed the gate after both fixes. A fresh controlled Chromium diagnostic also passed with a synthetic source marker adjacent to the failed assertion, including trace readability, screenshot masking and the scan of the HTML report.

A WebKit desktop run and its retry timed out waiting for the first scheduled banner. An independent run reproduced it. The local API returned the active banner, but the visitor’s early synthetic focus event left its initial pre-activation response on screen. Switching back to the hydrated visitor tab fetched the active publication. The regression now waits for the first gallery publication and foregrounds the visitor before checking the banner. The targeted Chromium and WebKit desktop tests both passed.

The complete functional browser matrix then passed all 205 cases in 6.2 minutes across the five configured Chromium, Firefox and WebKit projects. Its artifact scan reported zero blocked files. The inherited GET sampler, diagnostic retry and worker isolation ran separately as recorded above. An additional provider control found that an injected transport exception was classified as definite non-delivery. After separating pre-dispatch validation from the rehearsal send, a lost reply remains uncertain and the application makes no fallback Gmail call. Both provider and service-binding suites passed all eleven cases. The dependency audit, source privacy scan, formatting, lint, types and production build passed.

**Mobile performance on migrated fixtures.** Both inherited mobile checks passed in desktop Chromium using the specified CDP profile. All 40 cold loads met the JS, image, LCP and CLS budgets. Maternity had the slowest median time to usable at 2,412.4 ms (limit 3,000 ms). The highest LCP was 2,376 ms on Family (limit 2,500 ms). The 20 independent inquiries reached visible provider acceptance in 891.2–925.4 ms, each below five seconds. The artifact gate checked five files and blocked zero. The final workspace Vitest run passed 684 tests with the opt-in diagnostic run separately as recorded above.

### T020 owner sharing contract tests authored

The focused run of the owner sharing and V1 contract suites passed 136 cases, including all three authorization cases across the owner read, share and details operations. The remaining 27 owner cases stopped at the unimplemented authorized read (404). This identifies the T027 dependency. The changed-count, equal-count and rollback cases await a successful owner share before their behavioral results can be recorded. The retired-row fixture exercises replacement after retirement. T027 separately owns the transaction that retires existing rows. Workspace type checking passed.

### T021 baseline and reopened foundation privacy gate

The client-session suite now includes controlled clock, mailbox and grant fixtures, contract response checks, expiry boundaries and refused-resend controls. Its independently selected unknown-link check reached the current API 404 and failed on the missing X-Robots-Tag required by the private response contract. T030 owns the HTTP handler. T021 remains in progress.

The verification input contract accepts both letter cases and permits omission of the display hyphen. While authoring those cases, we ran the artifact scanner from an isolated temporary directory against a labeled plain-text attachment for each spelling. The focused command was `pnpm exec vitest run scripts/tests/privacy-gates.test.ts -t "withholds a verification proof"`. Uppercase with a hyphen was withheld. Lowercase with a hyphen and both compact spellings produced exit 0 and left the attachment in place. The negative controls used synthetic values and cleaned their temporary directories. No proof value is recorded here.

This failed the non-parallel T017 requirement to detect and discard unsafe retained output. T017 and its T019 acceptance gate were reopened. The recorded migration, restore, performance, isolation and browser results still stand.

### T017 and T019 closed after privacy verification

All 33 focused sanitizer and artifact tests passed again on the implementation checkout. The controlled Chromium retry preserved its failed assertion in Trace Viewer and its masked screenshot. Rechecking the retained diagnostic scanned 31 files with zero blocked. The original foundation measurements, migration and recovery evidence above still apply. [Redaction fix and controlled diagnostic results](./findings.fixed.md#t017-verification-code-retention--2026-11-26)

### T021 client verification tests authored

The suite contains 22 HTTP cases and reusable retained-code and matching-grant checks for the service stage. The added view and verify cases hold a completed authorized D1 summary result across an owner revocation and private edit. They require the original projection for the earlier request, an unavailable response for the later request, and the updated message only after a fresh share and verification. The focused baseline still fails at the missing private-response header and the two missing owner-read preconditions. Neither 404 demonstrates the authorization behavior. The behavioral service runs are due at T028–T029, with the HTTP repeats at T030. API types and focused lint passed.

### T022 verification delivery and scheduled controls authored

The five inherited scheduled-dispatch cases passed. Both new controls exposed existing behavior on migrated D1. Maintenance retained rows before and exactly at their proof-clock expiry in both verification tables. The health snapshot omitted sharing, verification and delivery failure groups. The ten delivery tests cover the reviewed mailbox, ordinary mail, redacted history, supersession, deletion, persisted acceptance and restart on either side of receipt commit. Their baseline stopped at the missing owner read. Types and lint passed. The delivery and maintenance implementations are due at T028 and T030.

### T023 owner and client component tests authored

The two component suites ran 31 cases. All six owner cases exercised the current editor. Its history labels the verification entry as sent, and the sharing actions, rotation guidance and off-state controls are absent. The 25 visitor cases await the public route at T032. They cover per-link forgetting, history restoration, delayed reads, delayed grant storage and expiry with independent clocks. Web types and focused lint passed. Repeat the owner cases at T031 and the visitor cases at T032.

### T024 desktop and mobile browser baseline

At the initial baseline, the session browser suite defined 19 journeys in each of the five configured projects (95 selections). They included synthetic-mail verification, separate and shared browsers, owner conflicts, lost replies, suspension, recovery, overlapping resend limits, Back navigation and independent device clocks. The local recovery helper stops the isolated API before taking and restoring its copy. A seeded smoke run reopened that copy and received HTTP 200 from the versioned bootstrap.

Desktop and mobile Chromium each ran the unknown-link and cross-origin wait-header cases. Both unknown-link pages lacked the accessible Forget action. The two header cases stopped at the missing owner sharing read (HTTP 404) before reaching a throttled reply. The retained results passed the artifact scanner (eight files, zero blocked). Repeat the same-response header comparison at T030 and the rendered countdown at T032. The restored API's two-generation signing-key rollback and replacement journey remains open under T024. The ordinary database restore smoke run provides separate evidence.


The subsequent Playwright listing found 20 journeys per project (100 selections), including the two-generation rollback case in all five. Its desktop and mobile Chromium runs both stopped at the T027 owner sharing read with HTTP 404 during setup. T033 owns the end-to-end rerun. [Run results](./findings.fixed.md#t024-signing-key-rollback--2026-11-26)

### T025 strict DTO tests and runnable US1 baseline

The eight-suite run (owner and client API, delivery, scheduled dispatch, two web component suites, V1 contract and shared DTOs) had 154 passing and 106 failing tests. All 13 new strict wire-schema cases passed. The 14 shared runtime cases await T026. The owner UI, maintenance, health grouping, unknown-link header and desktop/mobile Forget observations above reached current behavior. The missing owner route and public component registration are setup dependencies. T027 owns the changed-count and equal-count controls. Exercise the retained-code pair across issuance at T028 and redemption at T029, the wrong-client grant pair at T029, then repeat both pairs over HTTP at T030. T030 also owns the same-response wire and browser header comparison, and T032 owns the page countdown. The scoped preimplementation tests and the ordinary recovery smoke used synthetic data only.

### C1 retirement test exception

On 2026-11-26 the requesting project maintainer explicitly approved a one-time Constitution III exception for the missing pre-change run of the two-share retirement test. It covers only `retireSessionGeneration` in `apps/api/src/services/sessionShare.ts` at Git blob `1c0d738cfd2b500deea3834edd3b14f7ef4307eb`. The tests were written before the service, and their first recorded execution came after implementation. That execution passed, leaving uncertainty about whether this test would have caught the original defect. [Original run chronology](./findings.fixed.md#retirement-evidence-review--2026-11-26) · [Constitution governance](../../.specify/memory/constitution.md#L228)

Compensating verification on 2026-11-26 passed all 43 focused cases in four suites. The three retirement cases exercised two outgoing shares, preservation of an unaffected generation, rollback of an interrupted transaction, retry without a second revision change, and rejection of incomplete retirement evidence.

```text
pnpm exec vitest run apps/api/tests/session-generation.test.ts apps/api/tests/e2e-adapter.test.ts scripts/tests/private-browser.test.ts scripts/tests/privacy-gates.test.ts --reporter=dot
```

The exception expires at T033 sign-off or the next change to retirement logic, whichever comes first. Future executable changes follow the ordinary red/green requirement. [Storage tests](../../apps/api/tests/session-generation.test.ts#L70)

### A1 local rollback evidence

On 2026-11-26 the acceptance owner approved startup refusal and verified storage erasure for the local T024 rejected-binding check. In an isolated loopback run, two synthetic shares each had an unexpired code and grant at the fixed clock. Rotation and retry completed. The rollback gate rejected the retired configuration. New TCP connections to the web and API listeners each returned `ECONNREFUSED`. D1 contained two retirement markers, zero active outgoing links, zero outgoing codes and zero outgoing grants. The archived API subsequently started with the approved configuration, retained the pre-expiry clock and returned HTTP 200 from the versioned public bootstrap. [Local gate](../../scripts/e2e-server.ts#L336) · [Storage checks](../../scripts/session-rotation-fixture.ts#L64)

T076i still requires private HTTP results from the isolated release target. The recovered pair still owes the mail-free and verified replacement results on the same deployment. The last desktop and mobile browser runs stopped at the T027 owner read during setup. T033 owns the end-to-end rerun. [Rehearsal criteria](./quickstart.md#signing-key-rotation-and-rollback) · [T076i evidence record](#L138)

### US1 shared contracts and guarded owner writes

On November 26 the shared contract suite initially passed the 13 wire cases and failed all 14 shared cases because the runtime readers were absent. After T026 all 27 passed. The owner suite initially returned 404 on its first share read. Before adding the reviewed-count guard, the focused real-handler run passed private/share/revoke and the equal-count exchange. Both the increase and decrease cases returned 200, created one link and added one success audit. The same two cases require 409, zero links and zero new success audits. After adding the transaction guard those controls passed. The owner retirement case reached the client-view request, which still lacked the private response header at this stage.

```text
pnpm exec vitest run packages/shared/tests/session-share.test.ts apps/api/tests/session-share.test.ts apps/api/tests/session-generation.test.ts --reporter=dot
pnpm exec vitest run apps/api/tests/session-share.test.ts -t "owner reads the private state|reviewed duplicate count" --reporter=verbose
```

### T028 service resend baseline

The first direct service request was accepted by the synthetic mailbox. With the proof clock at 59,999 ms, the second request returned 202, produced a second delivery and replaced the original stored proof. The required result is 429, one send and an unchanged proof and expiry.

```text
pnpm exec vitest run apps/api/tests/client-session-service.test.ts --reporter=dot
```


The limited-resend service case passed after the reservation change. Before adding the verified summary projection at T029, independent active links each had a persisted valid grant. The crossed grant on the first link returned only verification-required. Its own grant on that same link also returned verification-required and failed the expected matching-summary assertion. Both controls run in the service command above.


All four direct service cases passed. The admitted original code redeemed at 14:59.999 after the refused resend, with exactly one send. The wrong-client grant received verification-required and the matching grant returned its own summary. Both controlled post-snapshot edits preserved the earlier authorized response, and both subsequent service requests refused the old link. The latter orderings were green on first execution.

At the HTTP boundary the owner, client and verification delivery suites ran 62 cases. The owner and delivery suites passed, including durable receipt repair, delayed sends and retirement. The HTTP identity, resend/redemption and snapshot cases passed. One overlapping-limit case returned a network-only wait of 360 seconds when the link required 85,860 seconds.


T030's combined quota returned the longer wait in both directions. All 29 client HTTP and scheduler cases then passed. On the real Home-origin request the initial Chromium 429 had a wire Retry-After of 60 seconds and a JavaScript value of null. Exposing that header to the configured web origin made the same assertion pass in both desktop and mobile Chromium.

```text
pnpm exec vitest run apps/api/tests/client-session.test.ts apps/api/tests/scheduled-dispatch.test.ts --reporter=dot
pnpm exec playwright test e2e/client-session.spec.ts --grep "wire and page JavaScript" --project=chromium-desktop --project=chromium-mobile --workers=1
```


### T031–T032 owner and private-page baselines

The six owner component cases passed after adding the panel and waiting for its own read. The independent two-share Chromium journey then verified both intended summaries on the real API. Before adding the deadline and return handling, the component suite still exposed private fields after expiry, while waiting for a history-return read, and after a delayed successful response. The resend button remained enabled during the 125-second retry interval. Both real overlapping-limit browser cases failed at the countdown step. The behind-clock held-response journey failed on the original page timing.


### T024 and T033 local US1 sign-off

The original 20 browser journeys passed on desktop and mobile Chromium, including both local signing-generation recovery controls on each target. A separate browser case passed on both projects using two fresh contexts, keyboard-only code requests, refused resends, the matching/crossed grant matrix on each link and axe scans of the verified page. The two matching reads delivered their four fields. Both crossed reads returned only verification-required. The intended browser retained its original code after the refused resend with one synthetic delivery. Revoking one link preserved the other. The suite exercised updated details on reload, offline deadlines and restoration. The storage check excluded client names, messages and raw link tokens from local storage, session storage and router history state. The project’s one-time C1 retirement exception expires with this sign-off.

The US1 JSON GET performance run passed the 500 ms nearest-rank p95 threshold on every concrete route with 200 synthetic clients. The selected inventory adds the owner sharing read to foundation. The Chromium mobile project reuses the desktop API measurement. The last combined UI and browser checks use the normal entry points and isolated synthetic providers. A previously ambiguous client-email locator now names its textbox, the two-link journey waits for persisted local Forget, and a component fixture now returns the same remembered expiry and a full 30-day lifetime for the replacement grant.

```text
pnpm exec playwright test e2e/client-session.spec.ts --project=chromium-desktop --project=chromium-mobile --workers=2
RI_GET_PROFILE=us1 pnpm exec playwright test e2e/performance.spec.ts e2e/client-session.spec.ts --grep "all JSON GETs|verified browsers disclose" --project=chromium-desktop --project=chromium-mobile --workers=2
```

### T034–T037 inquiry baseline

The three inquiry suites reported 15 failures and 33 passes. The existing form rejected timeframe and conditional fields, the API returned 400 on both changed-timeframe submissions, and the mail included placeholders for blank answers. The current component did not preselect an offered type or expose child details. On desktop Chromium all four selected scenarios failed. The offered preselection remained blank. The accepted, rejected and uncertain real replies each reached the pending test, but a failed refresh did not present a form recovery action. The test-only mailbox did not report the provider attempt count. The original 001-shaped POST already returned the required 400 recovery instruction without a claim or provider call.

```text
pnpm exec vitest run packages/shared/tests/inquiry.test.ts apps/api/tests/inquiries.test.ts apps/web/tests/inquiry.test.tsx --reporter=dot
pnpm exec playwright test e2e/inquiry.spec.ts --grep "pending inquiry survives|offered service preselection" --project=chromium-desktop
```

### T038–T041 local inquiry acceptance

On November 26 the shared, API, synthetic adapter and component inquiry checks passed (55 cases). The normalizer discarded hidden answers and enforced the length and date limits on applicable fields. Two distinct timeframes reached the mailbox in the two-minute window. A blank answer followed by an omitted one produced one dispatch. A unique synthetic marker from each of the accepted, rejected and uncertain submissions was absent from D1, the resulting recovery envelope and captured error logs. The repository and retained-artifact privacy gates also passed.

Desktop and mobile Chromium passed all 18 Contact and public navigation cases per project. In each pending-request case the recovery screen kept the last validated studio email. The same outcome appeared after the visitor restored the form.

| Original response | Visible outcome | POSTs through recovery | Provider attempts through recovery |
| --- | --- | ---: | ---: |
| 202 | Provider accepted the inquiry | 1 | 1 |
| 502 | Sending failed, with the original answers available for retry | 1 | 1 |
| 504 | Delivery uncertain, with instructions to check receipt | 1 | 1 |

For the 502 case, completing a fresh challenge and submitting explicitly brought the total to two POSTs, two provider attempts and one accepted message. The archived 001 Contact bundle at revision `bfed491b7ad99422e07d10e144a664737dfddd3a` ran on the same web origin against the current API. It kept its draft after the refusal. The new tab required a fresh selection, challenge and submit. With optional answers blank, a double click delivered once. The archived-client check passed on all five configured browser projects. US2 adds no JSON GET to the measured US1 inventory. Live mailbox arrival belongs to T071.

The P1 workspace passed formatting, lint, type checks and build. The full Vitest run passed 845 tests with one skipped.

### T066 local rehearsal baseline

The recorded T019 rollback module is present and matches its recorded SHA-256. The Wrangler account can read the D1 and R2 inventories. Four post-0004 rehearsal cases reached the private operator worker on local D1/R2 and received 404 for fixture preparation. The new cases cover normal pending repair, already identical history, conflicting history and an incomplete rewind. These are local baseline results. No native provider rewind is recorded here.

### T066 disposable Cloudflare rehearsal, November 26

The new disposable Worker, D1 database and two private R2 buckets use run `20261126-1a32b1`. The Worker has public routes, previews and cron disabled. The digest-verified T019 module served the 001 checks. Migration 0004 has SHA-256 `340695da1597aa0a0e70761ecf7c0d92d33b574a1e59488b157c86bc2ee48948`. Injecting a final failing statement preserved the legacy data and journal. The clean migration preserved four client records, five photographs, two rows in each dependent fixture table and the existing indexes. The migrated database had 30 named indexes and zero foreign-key violations. Actual D1 Time Travel returned the database to the recorded populated 001 snapshot.

With revision 1 of the recovered-publication fixture, the 001 R2 copy and a separate native rewind both returned an empty unversioned gallery and the approved photo in the bounded 001 feed. In both trials the withdrawn full, card and thumbnail URLs returned 404. The three approved URLs returned 200 and their expected bytes. The stored questionnaire response retained its original late submission time, a confirmed pending invitation retained its expiry, and a missing control expired. These provider checks read the invitation rows directly.

After migrating again, the post-0004 native trial captured the T017 clock, active link, unexpired code and grant, accepted repair receipts and an uncertain reservation. The second client was deleted after capture. The populated records reappeared on actual rewind. Two reconciliation passes verified five surviving client revisions, all eleven publication revisions, the saved message, one redacted surviving entry at its original time, zero deleted or uncertain entries and empty access and repair tables. The fixture used a private handler with no mail dispatch. On V1, native restore and restores of both v2 and v1 R2 copies passed the three-feed publication checks and all six derivative checks. Local recovery checks also refused conflicting history and an incomplete rewind, and deduplicated an identical historical row. The configuration baseline lacked the target/run clock scope and the proxy returned 404. The V1 read baseline returned 409 for the three feeds and the derivatives. The repaired paths passed their local tests.

The remote capacity fixture wrote 66,184 D1 rows, including index maintenance. Its 200 clients have 9,600 historical and 7,000 peak-week verification messages, 402 ordinary messages including the legacy controls, and 4,800 synthetic audit entries. The modeled verification peak is 1,000 sends per day in addition to ordinary business mail. The remote backup measured **6,162,705 bytes** with **63.27% headroom** against 16 MiB. Thirty such daily envelopes use 184,881,150 bytes. Each delayed cleanup day adds 6,162,705 envelope bytes while daily captures continue. An early inventory observed 620 live media bytes, 80 deletion-receipt bytes and 10,863 other non-envelope bytes. This is an observation before the outstanding delayed-cleanup exercise.

The local full-population restore passed with 88,469 metered batch writes. The user selected a split across UTC days on the existing account. The last verified Free allowance is 100,000 D1 writes per UTC day. The latest Billing Read connection returned HTTP 401 and the historical scoped token expired on November 24. [Cloudflare D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)

The [GitHub Actions authorization](https://github.com/sg921216/radiant_images/actions/runs/45887302363) passed seven checks on the isolated `ops/t066-20261126` branch. The private Cloudflare alarm accepted that run and reported November 27 at 00:10 UTC. The deployed preflight read 200 clients, 17,002 emails, 4,800 audits and a 6,162,705-byte envelope. Its account-scoped Analytics SQL binding returned the same 68,439 writes as GraphQL. When the alarm fires, it checks the new day's usage, reserves 90,000 writes, and records a durable claim before the first mutation. It verifies refusal at day 28, the eligible restore and reopening, and saves the physical inventory. The result or failure is written to the private rehearsal bucket. The Windows task only copies that receipt into local evidence when available. [Capacity status, private result path and readback command](./evidence/t066-capacity-20261126.json)

T066 remains open for the native-size restore result, delayed physical cleanup and remaining questionnaire handler cases, including unavailable authoritative input. T077 depends on the complete T066 rehearsal.

### Additional browser and discovery checks

The broader browser run passed 115 of 117 on Firefox desktop and WebKit desktop/mobile. WebKit lost the synthetic mailbox count during two timer-replay cases. Advancing directly to each explicit quota boundary preserved the original assertions and both cases then passed on all five browser projects (10 checks). The three non-Chromium projects passed every Contact case in the broader run.

T042's public projection and bulk-read suites passed 13 cases. The populated V1 response projected only public image fields and three derivative URLs, showed the General hero and eligible category flags, and ordered the quotes. The same paths reflected the committed withdrawals. The existing D1 ordering controls covered the concurrent hero/gallery change.

### T043 component tests and handoff

The focused Home, Portfolio and service-page run executed 19 tests. Eight passed, including all three existing service galleries, image-failure recovery and the six header links in their established order. Eleven failed at visitor-facing assertions for the unpublished Home introduction and hero placement, missing category filters, missing testimonials, and absent service-area copy. These failures establish the baseline for T046–T048. The web type check, targeted ESLint and Prettier checks passed.

Reproduce with `pnpm exec vitest run --project web apps/web/tests/portfolio.test.tsx apps/web/tests/publicContent.test.tsx`. T044 is the next local task. Its browser fixture and Portfolio spec are partially drafted. The full-stack browser cases and the raw HTML and hydration checks still need to be completed and run.

Before US3 application changes, the P1 runtime source was saved locally as `.wrangler/recovery-rehearsal/20261126-1a32b1/p1-candidate-source.zip` (SHA-256 `a2da14be9de1e1202b601567c110b3e0465ce65a76536ff410247be6dfb92a19`, base revision `1e183a8195b0b1a132b48469e31dc824980ae1d0`). It can be overlaid on that checkout for the matched P1 candidate. The linked capacity record identifies the hosted T066 receipt and its local readback command.

### T044–T045 discovery baseline, November 26

The seeded API and bulk-read suites passed all 13 cases. The component suites passed eight and failed eleven at the Home hero, introduction, portfolio filters, quotes, social links and service area. On desktop Chromium both script modes returned the build-time description at the filtered Portfolio URL. Home and the three service pages still displayed the withdrawn fixture after 41 seconds of controlled elapsed time during a held refresh. The open-window quote check failed because Home did not render the approved quotation. The baseline Home artwork also remained after selecting a General hero.

The eight-page alias checks found no structured business data with JavaScript on or off. Raw Home had no embedded publication to compare during the fixture swap. A withheld public read still served the static document with HTTP 200. Eleven renderer cases failed while fifteen inherited routing cases passed. Both origin and service-binding cases returned the static shell, neither cancelled stalled headers or body reads, and the private gateway returned no seeded quotation. The three pending-inquiry controls passed. The response-loss control also retained the changed address and the receipt-confirmation action through a second outage.

```text
pnpm exec vitest run apps/api/tests/public.test.ts apps/api/tests/bulk-reads.test.ts apps/web/tests/portfolio.test.tsx apps/web/tests/publicContent.test.tsx scripts/tests/web-worker.test.ts
pnpm exec playwright test e2e/portfolio.spec.ts e2e/seo.spec.ts e2e/inquiry.spec.ts --project=chromium-desktop
```

### T046–T050 · Local discovery and publication, November 26

Rebekah approved the eight titles and descriptions in [the marketing metadata](../../packages/shared/src/marketingMetadata.ts) and may revise them later. T070 still tracks the other content, permissions and Pixieset checks. The build validates the defaults against the eight prerenders and reserves space for both request-specific hashes within the 2,000-character CSP header line.

The discovery browser run passed 125 of 125 cases with zero retries across Chromium desktop and mobile, Firefox desktop, and WebKit desktop and mobile. Each project checked all eight document aliases with JavaScript enabled and disabled, one redirect preserving the query, current copy after an edit, one matching JSON-LD block, canonical URLs and private sitemap exclusion. Hydrated pages reported zero CSP violations or page errors. Portfolio retained its selected category and photo order in both modes. The 60-photo gallery passed at 320, 768 and 1,280 CSS pixels. Home hero selection, clearing and fallback and the independent branding Home also passed their component checks. US3 uses the existing public bootstrap GET.

Each open-tab portrait case warmed the publication, held an old reply, committed a withdrawal and inspected the original page with a controlled browser clock. The table gives the **largest observed upper bound in milliseconds across the five projects**, measured from just before the fixture commit. The test advanced 41 seconds before checking the screen. The released late reply never restored a withdrawn photo. A fresh healthy read restored the approved control.

| Original page and placement | Stalled refresh (ms) | Suspended tab on return (ms) |
| --- | ---: | ---: |
| Home, ordinary portrait | 41,011 | 41,066 |
| Maternity | 41,016 | 41,051 |
| Newborn | 41,018 | 41,050 |
| Family | 41,011 | 41,096 |
| Home, former hero after clearing | 41,004 | 41,066 |

Separate Home, Portfolio and Contact windows verified quotation and portrait removal, rejected late replies and retained the inquiry draft after recovery. All five projects passed the pending-send cases for 202 acceptance, definite 502 rejection and uncertain 504. Each kept one original POST and provider attempt through the outage. Only the visitor's explicit retry after the 502 added a send.

The local Worker tests exercised a configured API origin and a private candidate API binding. Each performed one credential-free public read. Invalid publications produced a recovery document. Across all eight routes, stalled headers and stalled bodies were cancelled at 2,000 ms on the controlled clock. By 2,500 ms GET supplied a keyboard-accessible retry and studio address, HEAD supplied an empty body, and both returned 503 with no-store and a two-second retry interval. The next healthy request returned 200. The local private gateway also served the updated script-free Home after quotation removal, and the generated rehearsal web Worker rendered a seeded Home from its paired API binding.

On each of the five browser projects, an already-open filtered Portfolio updated its description, structured data and footer on the next 25-second refresh. A fresh script-free GET returned the same new description within the 60-second budget. The archived 001 Contact form also passed on all five projects using its own Worker, asset routing and build scripts against the current API. The two-stack isolation run verified independent publications after peer reset and shutdown. A further 31 desktop Chromium checks passed across pricing, print, PDF, navigation, accessibility, banner scheduling, gallery editing and inquiries.

At the end of the local run, T050 was waiting for T066 and T077. The [November 27 private deployment](#t050--private-discovery-deployment-november-27-utc) records the subsequent gateway and cache checks and the outstanding CPU cohort.

`pnpm check` passed formatting, lint, type checking, 888 tests and the build. The default suite skips one opt-in private diagnostic. The accessibility suite also passed on Chromium desktop and mobile after adding Portfolio to its eight-page navigation and keyboard checks.

### T051 and the category portion of T055 · Local owner editing, November 26

Before implementing the category writer, the seeded Worker contract suite passed the existing read of the three fixed services and failed 19 cases. Sixteen reached an undeclared 404 on the authorized category PUT. The three session-denial cases returned the expected 401 or 403, but recorded zero correlated category failures. The separate Chromium check loaded Family and its pricing with scripts disabled, signed the owner into a separate context and read the category list with its edit tag. Its rename PUT also returned 404. The remaining editor baselines belong to T052–T055.

The closure test then observed a 503 with no sanitized category diagnostic. The six inherited pricing, FAQ and page writers returned 412 for a weak tag. T052 requires HTTP 400 for unsupported syntax and reserves 412 for a well-formed stale revision.

### T057 · Local category publication

The focused suite passed all 64 shared-schema and Worker tests, including 25 category API cases. Two owner saves with the same revision produced one winner. A stale retry preserved the winning list. A category with both a published portrait and a client retained both assignments through each flag change and re-offer. Removing it returned 409 with both dependencies. A forced write failure and a forced success-audit failure each rolled back the rows and revision. During recovery closure a denied write produced one redacted diagnostic without writing an audit to the closed database.

All five Playwright projects passed the fixed-service rename through the real owner API. A separate visitor with scripts disabled saw the new Portfolio label, followed it to the original Family pricing URL and saw the original Family heading and package text.

Reproduce with `pnpm exec vitest run apps/api/tests/categories.test.ts apps/api/tests/content.test.ts apps/api/tests/pricing.test.ts packages/shared/tests/categories.test.ts` and `pnpm exec playwright test e2e/site-content.spec.ts`.

`pnpm check` passed formatting, lint, type checking, 919 tests and the build. One opt-in diagnostic was skipped. Another focused run passed all 164 public API, category and V1 contract cases after the input and published schemas began sharing the same uniqueness check.

### T052–T055 · Local owner editor baselines, November 26

The 12 seeded HTTP cases in `apps/api/tests/testimonials.test.ts` and `apps/api/tests/site-content.test.ts` expected authorized owner reads with reviewed revisions. Both reads returned undeclared 404s. The two existing restore cases, extended to exercise these editors on both snapshot formats, also reached a 404 on the owner site read. The selected-hero deletion test expected a 409 before any R2 read and observed a 500 on its first instrumented R2 access. Holding the Home request open allowed the overlapping delete to reach authentication (401) instead of receiving the coordinator's busy response (429).

On desktop Chromium, the Home/footer, testimonial and category editor cases first rendered their seeded visitor content and signed in a separate owner. All three timed out at the missing dashboard links. These are the baselines for Home, descriptions, social profiles, testimonials and the category UI. The earlier fixed-service rename already reached the API independently. Reproduce with `pnpm exec playwright test e2e/site-content.spec.ts --project=chromium-desktop` and the corresponding Vitest files above plus `gallery.test.ts`, `gallery-mutations.test.ts` and `recovery-rehearsal.test.ts`.

The two routed React baseline cases also stopped at the missing Site content link. A later response-loss control passed after the editor existed. A separate case committed a social edit and returned a temporary error on the following readback. The editor showed no publication to review and its Save button stayed available. The correction distinguishes acknowledgement of the write from failure of the subsequent read. Neither recovery path resubmits a write automatically.

The deployed-style local Worker path exposed a separate correlation issue. A coordinated Home save returned 200 but its response request ID matched zero success audits. The front Worker and the gallery coordinator generated different IDs. The regression checks the returned ID on success, stale revision and busy refusal.

The Home component initially announced a generic validation message before the required correction. The regression now requires the exact alert “Enter a Home introduction before saving.” and verifies focus and retention of the whitespace-only draft.

### T054–T061 · Local owner publication, November 26

The owner can edit categories, testimonials, Home content, the eight page descriptions and footer profiles. The Home, descriptions and social sections have independent revisions. An invalid introduction leaves the previous public copy visible. A dirty social draft retains its reviewed revision when another owner publishes links and the first owner saves Home. A stale save and a lost acknowledgement both let the owner inspect the current publication before explicitly retrying. Sign-out and expired authentication clear the private editor.

The Worker tests verified fresh consent for changes to a quotation or attribution, preservation of the original approval time on reorder, and rollback of both data and revision on a failed success audit. Category withdrawal retained the synthetic client and photo assignments. The gallery coordinator refused removal of the selected hero before any R2 access. The API cases checked that each refused save produced one failure record with the action, outcome and request ID. The assertions excluded draft wording, names, quotations, attributions and profile addresses from those records.

All 50 owner and visitor browser cases passed across desktop and mobile Chromium, desktop Firefox, and desktop and mobile WebKit. The table gives the slowest observation across the five projects. Timing started immediately before Save. The script-free visitor reloaded and checked the HTTP 200 document. The already-open visitor advanced one 25-second refresh interval on its controlled browser clock and checked the new content. Every observation met the 60-second limit.

| Publication | Fresh script-free page (ms) | Already-open visitor (ms) |
| --- | ---: | ---: |
| Home introduction, service area and selected hero | 233 | 25,280 |
| Clear the Home hero | 277 | 25,282 |
| Social links | 242 | 25,274 |
| Page descriptions | 290 | 25,332 |
| Publish a testimonial | 385 | 25,405 |
| Remove a testimonial | 261 | 25,286 |
| Category withdrawal and rename | 290 | 25,261 |
| Re-offer a category | 231 | 25,249 |
| Newborn page copy | 273 | 25,262 |
| Family page copy | 203 | 25,211 |
| FAQ | 506 | 25,602 |
| Pricing | 230 | 25,237 |

A stale pricing draft preserved the winning Family price of $345.50 on the service page, in print and in each generated PDF. Each of the five three-page downloads contained the matching revision, the original Maternity and Newborn prices, and text within the page bounds. To repeat the PDF check, run `scripts/check-pricing-pdf.py` with the downloaded file, `--revision` from its filename and `--family-price` set to $345.50. The category rename also reached a verified client and a new email preview. The previously sent email retained its original wording.

Reproduce the browser results with `pnpm exec playwright test e2e/site-content.spec.ts e2e/client-session.spec.ts -g "category rename|Home and footer|testimonial permission|owner category|independent Newborn|stale price draft|lost testimonial reply|each have one owner editor"`. The complete `pnpm check` passed formatting, lint, type checking, 939 tests and the build. One opt-in diagnostic was skipped.

### T062 · Local SC-004 and GET measurements

The two-share Chromium journey passed again against the same local build. Two synthetic clients saw their respective summaries after an owner edit, and revoking one link preserved the other. Together with the five-project editor observations above, this covers the local share, revoke, rename, withdraw, re-offer and explicit retry journeys.

All 24 GET operations selected by the release inventory passed their response contracts and the 500 ms p95 limit on the local Worker stack with 200 synthetic clients and 60 fixture photographs. Each operation had 10 warm-ups and 100 measured requests at concurrency five. The measured p95 values were 213.37 ms for `/admin/categories`, 60.32 ms for `/admin/testimonials` and 58.98 ms for `/admin/site-content`. The highest p95 across the complete inventory was 288.15 ms. To reproduce, set `RI_GET_PROFILE=release` and run `pnpm exec playwright test e2e/client-session.spec.ts e2e/performance.spec.ts --project=chromium-desktop -g "two shares retain separate summaries|all JSON GETs"`.

These measurements record local HTTP elapsed time. At this checkpoint T062 and Checkpoint B were waiting for T050's private candidate verification and provider CPU cohort. The 7:10 p.m. Eastern rehearsal gated that deployment sequence through T066 and T077.

### T066 · Questionnaire recovery through the restored handlers, November 26

| Restored application | Recovery points exercised locally | With authoritative input | Without authoritative input |
| --- | --- | ---: | ---: |
| V1 on 0004 | v1 R2 envelope, v2 R2 envelope, simulated bookmark rewind | 3 passed | 3 passed |
| Archived 001 on 0001–0003 | v1 R2 envelope, simulated bookmark rewind | 2 passed | 2 passed |

Each case captured one completed response and several pending invitations. A client submitted after capture and another client was deleted. The operator ran reconciliation twice, reloading the Worker module for the second invocation. With authoritative input, the owner saw the original answers and time exactly once. The old token returned 409. The unused control retained its original expiry, accepted one submission and refused a second. Without authoritative input, the late invitation expired with its original questions and redacted history. The previously completed response survived, and the deleted client and token both returned 404. Recovery made zero mail calls. A separate explicit owner reissue delivered one new invitation to the in-memory synthetic mailbox.

The first four V1 cases reached a missing rehearsal endpoint and returned 404. The loopback forwarding control also returned 404, and the CLI initially rejected the command. On 001, using the V1 owner reader against the old schema failed to read the client and the check returned 409. Pairing the 001 API and shared package at `bfed491b7ad99422e07d10e144a664737dfddd3a` with the digest-verified T019 restore module passed all four applicable cases. The generated observer binds only the selected disposable D1 database. [Commands and private fixture inputs](./quickstart.md#migration-and-recovery)

The three focused recovery and CLI suites passed all 40 tests. The archived qualification passed its four additional cases. Workspace lint, type checking, the web build and the source privacy scan passed. Prettier passed with the generated Wrangler and virtual-environment directories excluded explicitly. The unmodified `pnpm check` command stopped while enumerating an inaccessible generated directory. The full Vitest run reported 946 passes, one skipped diagnostic and one failure in the rehearsal-binding test. Its esbuild process could not read a parent directory to resolve the Worker entry point. The API build and both observer packaging dry runs encountered the same sandbox restriction.

T066 remains open for the hosted questionnaire trials, full-size restore receipt and delayed physical cleanup. The last recorded alarm was scheduled for November 27 at 00:10 UTC. During this run Wrangler could not reach the Cloudflare authentication server to refresh its login, and the Cloudflare connector required unavailable approval to read the private receipt. [Hosted capacity record](./evidence/t066-capacity-20261126.json)

### T066 · Hosted capacity restore and retention, November 27 UTC

The private alarm verified the full restore at 00:10:05 UTC. A fresh read of its R2 receipt matched the run ID, GitHub authorization and all three expected counts. The day-28 copy was refused. The eligible copy recovered 200 clients, 17,002 emails and 4,800 audit rows. The prior note returned and its review revision changed. The two buckets held 42 objects totaling 6,206,841 bytes. [Capacity receipt](./evidence/t066-capacity-20261126.json)

A second disposable target, `20261127-a13ee4`, exercised retention with small synthetic records. Both private buckets were inventoried by object key. The maintenance clock simulated the indicated days. At day 32 the injected deletion outage left the overdue objects physically present. From that retained inventory, healthy maintenance at the day-30 and day-31 clocks produced the following readbacks.

| R2 inventory | Objects | Backup bytes | Private photo bytes | Manifest bytes | Deletion receipt bytes | Other bytes | Total bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cleanup unavailable at day 32 | 15 | 8,779 | 12 | 610 | 80 | 1,697 | 11,178 |
| Healthy maintenance at day 30 | 5 | 0 | 0 | 0 | 80 | 729 | 809 |
| Healthy maintenance at day 31 | 4 | 0 | 0 | 0 | 0 | 649 | 649 |

For the capacity population, 30 daily envelopes plus the measured 620 bytes of live media, 80 bytes of receipts and 11,244 other bytes total 184,893,094 bytes. With two extra daily copies and one additional withdrawn fixture held through cleanup (12 private photo bytes and a 610-byte manifest), the modeled total is 197,219,126 bytes. The modeled peak leaves over 9.8 GB against the 10 GB-month Standard storage allowance if sustained throughout the month. Other account usage is outside this fixture. [R2 Standard pricing](https://developers.cloudflare.com/r2/pricing/)

### T066 · Hosted questionnaire recovery, November 27 UTC

All ten trials passed on disposable run `20261127-a13ee4`. Each used a real R2 copy or D1 Time Travel bookmark. A synthetic client submitted after capture and the owner deleted a second fixture client. Each trial repeated reconciliation after redeploying the operator, reopened private application access, and verified four cases through the matched questionnaire and owner HTTP handlers. [Per-trial outcomes, operator versions and R2 inventories](./evidence/t066-hosted-20261127.json)

| Restored application | Recovery points | Authoritative source present | Authoritative source unavailable |
| --- | --- | ---: | ---: |
| Archived 001 on its original schema | v1 R2 copy, native D1 bookmark | 2 passed | 2 passed |
| V1 after migration 0004 | converted v1 R2 copy, v2 R2 copy, native D1 bookmark | 3 passed | 3 passed |

With the source present, the late answer returned once at its original submission time. The unused invitation retained its deadline and accepted one submission. Without the source, both pending invitations expired and the old questionnaire stayed closed. The completed response, question snapshot and redacted history survived. The deleted client and invitation stayed unavailable. Recovery dispatched zero messages. After each of the five unavailable-source trials, one explicit owner reissue reached the synthetic mailbox and its new link accepted the answer. The old link still refused it.

The old-schema operator SHA-256 was `8bd86115d9b7e4d57087afb4294deb9d0d8f0e0a66289cf07a256eee7ed7a6d6`. Its reader used archived revision `bfed491b7ad99422e07d10e144a664737dfddd3a`. The V1 operator used revision `2bc70b8` and the 0004 digest recorded above. The workspace check passed formatting, lint, types, 947 tests and both production builds. One opt-in diagnostic was skipped. T066 is complete. [Recovery and readback procedure](./quickstart.md#migration-and-recovery)

### T077 · Private P1 candidate, November 27 UTC

Run `qa1127` used the archived P1 source with SHA-256 `a2da14be9de1e1202b601567c110b3e0465ce65a76536ff410247be6dfb92a19`. Its 0004 migration and backup implementation matched the recovery build. Each version below served 100% of its private Worker deployment. All four had workers.dev and version previews disabled.

| Worker | Active version | Module SHA-256 |
| --- | --- | --- |
| Web | `980f0f62-cacc-4063-bbb2-05d7776caba6` | `6e3266c9f557f386b0ab90e5325e5a97c879ad0235c41e911aa24408f1cb42a8` |
| API | `9138968d-dc1d-4ef0-84f6-133b09e8e6ca` | `88055a223199304787dbec4eb2d619e3427730e37e1606c8a819c28171e688e8` |
| Synthetic mailbox | `32d502c6-daaa-4f37-8597-274fbf0a260d` | `91f92c1d403cc2949ffa7285cbf4625f3a3305646474b2cc3ae137228af2d9ca` |
| Fixture runner | `98b74a5f-4dce-4049-a483-e8cd464f9e67` | `4e644292488e26b1a6f7bafd50eb7c6144142c1fc277c2902c205949995bde2d` |

The sorted path and SHA-256 manifest for 65 client assets hashed to `56a7cff4343e46d97f7f6efe9d13cb79e434fcef35d675418b4c8e33af74fb0d`. The API used the run's synthetic mailbox service binding. Its only secrets were the isolated application signing and rate-limit keys and the existing private browser-acceptance Turnstile widget secret. A Chromium client opened the deployed private page, requested one code, verified it and read the expected name and session type. The authenticated tester consumed the single message in memory. Forgetting the browser returned it to the verification prompt and the owner then revoked the share. The Contact inquiry is the remaining T077 journey.

A readback of all four deployed JavaScript modules matched their local bundle hashes. Cloudflare listed no custom domain for any of the four Workers. The loopback web and API gateways each returned 403 to an outside origin. The mailbox sender binding returned 404 for the tester subscription operation. The tester entry point returned 503 to another run attempting to subscribe to the designated fixture recipient.

At 04:15:07 UTC the visitor saw the Contact thank-you screen. The candidate recorded one successful inquiry send with request ID `93f636e9-8444-4e04-ac96-addc24563b79`, and the tester received the message. The tester compared it with predetermined fixture text and reported a mismatch. The comparison retained neither the message nor individual field results. This proves delivery and leaves the field comparison open.

For the independent follow-up case, the loopback tester compares the accepted Contact POST with the message delivered by that same candidate. It uses the selected category's published name and compares both the envelope and all submitted fields, including optional fields and multiline text. Only the status, request ID, field count and match results are retained. Local controls accepted a changed submission with a multiline message and rejected both an altered field and an altered reply address.

At 04:25:18 UTC the follow-up returned HTTP 202. The controlled receiver matched all six submitted fields, sender, recipient, reply address and subject. The candidate database recorded one successful `inquiry.send` audit event for the same request ID, `11e3df1e-4053-4e8e-b98f-a6580ad3a79b`. The comparison finished and its three local gateways stopped. Together with the verified client summary on the same builds, this closes T077 and Checkpoint A.

### T050 · Private discovery deployment, November 27 UTC

Run `qa1127` now serves the US3 web and API pair built from discovery commit `c1f73343f8a889b676c5b5a4c443a4b61bc2f845` with the public-read cache correction below. Both deployed module hashes matched their local bundles. The web service binding reaches this API. The [private deployment record](./evidence/t050-private-20261127.json) includes the changed source file hashes, 65-asset manifest digest, active versions and each observed redirect target.

| Worker | Active version | Module SHA-256 |
| --- | --- | --- |
| Web | `9c6cd83c-ad63-4b2c-a458-3dbbe3511483` | `40eb83e1450c950a925adac56e6c9800968da817ef33c604df342328b57c5bbf` |
| API | `d9271f55-786a-4eb9-85a5-1c0ebc06e333` | `469ecc1e7bbfebee772dc478ca0129b0ff371d232fcb9b8438dc1de1ec682bea` |

All 23 asset aliases passed for GET and HEAD. Each of the 46 requests made one 308 redirect, preserved its complete query and returned 200 on the canonical path. HEAD returned an empty body. The filtered Portfolio kept Family selected. Each of the eight raw documents had a distinct title and description, its own canonical and one JSON-LD block. The deployed sitemap contained exactly those eight canonical URLs.

The original private build returned `Cache-Control: no-store` on successful public reads. All three front-Worker bootstrap tests reproduced the error. Forwarding the coordinator’s successful cache policy corrected the response header. A further test reproduced an immediate reread after a synthetic edit within the cache lifetime. The public-read coordinator now reuses validated public JSON for at most 20 seconds, under the existing admission limit. Separate response keys preserve the archived, 001 and V1 contracts. Tests cover request ID renewal, expiry at 20 seconds, explicit bypass, restore refusal, owner-route exclusion and the existing uncached origin read.

On the corrected private pair, the first bootstrap request missed and the next two hit with reported ages of one and two seconds. From immediately before each D1 mutation, a fresh script-free Home showed a synthetic quotation within 19.322 seconds and removed it within 19.849 seconds. The first read after removal still showed the warm publication. The final read confirmed withdrawal and the fixture returned to its original state.

The 11 bulk-read regression cases passed on both the archived candidate source with the correction and the current workspace. The final workspace check passed formatting, lint, types, 951 tests and both builds. One opt-in diagnostic was skipped. The privacy scan checked 636 files with zero blocked.

One request to Portfolio confirmed that the provider trace could match both deployed versions and distinguish API CPU, web CPU and gateway elapsed time. At the November 27 checkpoint, the qualifying ten-request cohort was waiting for the fixture photographs. The available load fixture had 20 synthetic textures per service, all 180 variant checksums matched, and its manifest recorded `approvedPhotos: false`. The Workers settings reported the Standard usage model and no explicit CPU override. The November 27 billing subscription read was denied, leaving the plan unconfirmed at that checkpoint. T050 and T062 were still open. [Cohort procedure and CPU rule](./quickstart.md#search-accessibility-and-performance-checks)

#### T050 · Predeclared Portfolio CPU measurements, December 2

The account owner confirmed **Workers Free** on December 2. T050 passes the CPU check when the maximum web Worker CPU time across all ten qualifying `GET /portfolio` requests is **10 ms or less**. [Project acceptance rule](./plan.md#renderer-cpu-and-included-usage) · [Cloudflare CPU limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time)

Cloudflare still assigns 100% of traffic to each November 27 version listed above. The web Worker’s private API binding matches the recorded API, and the web Worker has no explicit CPU override. The billing connection and the documented Billing Read fallback returned HTTP 401. The operational connection returned HTTP 403. [Earlier billing evidence](../001-radiant-images-website/evidence/cloudflare-billing-read-20261116.json)

Run the five pairs below in order through the private web service binding using `GET /portfolio`. Let the 20-second bootstrap cache expire before the first request of each pair, then send the second immediately after the first response. Match every HTTP 200 raw Portfolio document to its provider invocation and deployed versions. Record the observed cache condition, request identifier, web and API CPU, gateway elapsed time, and the maximum web CPU across the ten requests. A missing sample keeps T050 open. [Measurement procedure](./quickstart.md#search-accessibility-and-performance-checks)

| Pair | After cache expiry | While cache is warm |
| --- | --- | --- |
| 1 | `t050-cold-01` | `t050-warm-01` |
| 2 | `t050-cold-02` | `t050-warm-02` |
| 3 | `t050-cold-03` | `t050-warm-03` |
| 4 | `t050-cold-04` | `t050-warm-04` |
| 5 | `t050-cold-05` | `t050-warm-05` |

The owner accepted **38 photographs** as sufficient for T050. The local fixture inventory contains 18 family PNGs in `fixtures/family`, 11 maternity PNGs in `fixtures/maternity`, and 9 newborn PNGs in `fixtures/newborn`. All 38 have distinct SHA-256 digests. All five cohorts used this set. On December 17 the owner extended this benchmark to [T068](#december-17-benchmark-and-release-checks).

#### T050 · Private Portfolio CPU results, December 3 UTC

**The first two cohorts exceeded the Workers Free limit.** The original maximum was **29 ms** and the optimized maximum was **24 ms**, against the 10 ms limit. Eight of ten requests met the limit in each cohort. All 20 returned HTTP 200 and identical raw HTML, with all 38 photos verified in order both in the visible figures and in the embedded publication. Each cold request followed at least 21.5 seconds without a bootstrap read. Each warm request followed its cold response immediately. The direct readbacks after all ten pairs returned a cache hit. [Per-request provider evidence and artifact hashes](./evidence/t050-portfolio-cpu-20261203.json)

| Request | Original web CPU (ms) | Optimized web CPU (ms) | Original API CPU (ms) | Optimized API CPU (ms) | Original gateway (ms) | Optimized gateway (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `t050-cold-01` | 29 | 24 | 4 | 3 | 506 | 397 |
| `t050-warm-01` | 9 | 2 | 3 | 2 | 104 | 134 |
| `t050-cold-02` | 15 | 2 | 3 | 3 | 383 | 204 |
| `t050-warm-02` | 7 | 2 | 3 | 2 | 112 | 145 |
| `t050-cold-03` | 4 | 18 | 2 | 3 | 189 | 345 |
| `t050-warm-03` | 4 | 2 | 2 | 2 | 136 | 92 |
| `t050-cold-04` | 5 | 2 | 1 | 2 | 202 | 201 |
| `t050-warm-04` | 5 | 2 | 1 | 1 | 108 | 93 |
| `t050-cold-05` | 8 | 2 | 2 | 2 | 235 | 181 |
| `t050-warm-05` | 8 | 2 | 2 | 1 | 100 | 92 |

Both runs used the private `qa1127` target, the archived US3 source and the API version recorded above. The fixture loader stripped metadata, read back and hashed all 152 private R2 objects, and verified the three D1 category counts. The optimized web version was `5fdb615c-5d3a-4469-8a27-f38c95a8bc94`. Cloudflare's web and API module hashes matched the local artifacts before the repeat. Each version carried 100% of its Worker's traffic. The web Worker had no configured CPU override. Workers.dev and version preview URLs were disabled. Wrangler reported zero changed static assets. [Original deployment and source overlays](./evidence/t050-private-20261127.json)

The renderer read the full public bootstrap on every request. An exact match let an isolate reuse the validated data and escaped hydration payload. The second build also reused the Portfolio body for the same effective category when there was no scheduled banner. The response remained `no-store`. All 42 focused Worker and Portfolio tests passed, including category changes, withdrawal, invalid or unavailable bootstrap and banner expiry. All 15 selected Playwright checks passed across five Chromium, Firefox and WebKit projects, covering script-free and hydrated category selection, failed saves and hero replacement. On the optimized deployment, all 46 GET and HEAD alias chains redirected once with HTTP 308 to the expected canonical URL and query, then returned HTTP 200. HEAD bodies were empty, all eight routes had distinct metadata and the filtered Family Portfolio contained 18 figures.

`pnpm check` passed formatting, lint, type checking, 1,008 tests and the production builds. One opt-in test was skipped. The source privacy check passed with 654 files checked.

After the second cohort, T062 and Checkpoint B still depended on a passing T050 cohort. Under the plan's paid fallback, the modeled renderer workload projects a **$5 USD monthly Workers account charge** if other usage fits the included allowances. At 5,000 visits and three documents per visit, charging every render at the observed 24 ms maximum gives 15,000 document requests and 360,000 CPU ms per month. Even 30 days at the busy-day estimate gives 45,090 documents and 1,082,160 CPU ms. Workers Paid includes 10 million requests and 30 million CPU ms per month. This estimate covers the renderer. T068 measures the full application workload. A paid rerun requires Rebekah's recorded approval and must meet the lower of 25 ms and the configured limit on that deployment. [Project CPU rule](./plan.md#renderer-cpu-and-included-usage) · [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)

#### T050 · Workers Free follow-up, December 3 UTC

**The final private cohort passed all ten predeclared requests on Workers Free.** The maximum web CPU was **8 ms** against the 10 ms limit. All five warm requests took 1 ms. All 30 scored responses across these three builds returned HTTP 200 with the 38 expected figures and matching embedded gallery in order. The separate readiness GET before each cohort took 22, 11 and 11 ms respectively. The last readiness GET exceeded 10 ms. Each cohort used the same predeclared IDs, fixture and 20-second upstream cache conditions. [Provider observations, deployment versions and digests](./evidence/t050-portfolio-cpu-free-20261203.json)

| Request | Time-zone and head changes, web CPU (ms) | Prerendered shell, web CPU (ms) | Final web CPU (ms) | Final API CPU (ms) | Final gateway elapsed (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `t050-cold-01` | 1 | 17 | 8 | 3 | 301 |
| `t050-warm-01` | 1 | 2 | 1 | 2 | 89 |
| `t050-cold-02` | 17 | 10 | 2 | 2 | 216 |
| `t050-warm-02` | 1 | 1 | 1 | 2 | 89 |
| `t050-cold-03` | 2 | 3 | 8 | 2 | 256 |
| `t050-warm-03` | 1 | 2 | 1 | 3 | 88 |
| `t050-cold-04` | 1 | 2 | 2 | 2 | 165 |
| `t050-warm-04` | 1 | 1 | 1 | 1 | 84 |
| `t050-cold-05` | 23 | 3 | 3 | 2 | 237 |
| `t050-warm-05` | 1 | 1 | 1 | 1 | 129 |

Three fresh local workerd processes spent 10 ms each constructing a date formatter to validate the time zone. The shared validator now uses the runtime's primary time-zone list, with the existing formatter for aliases and other accepted forms. The web Worker escapes metadata directly and fills the built Portfolio shell from the validated public snapshot. A parity test compares its output byte for byte with React across category choices, empty galleries, scheduled announcements, quotations in alt text and social links. The Worker bundle excludes the browser PDF engine, uses minification and reads the cancellable bootstrap stream directly. The compressed web upload fell from 931.99 KiB after the time-zone change to 257.04 KiB. Chromium also downloaded the winning pricing PDF after a stale owner save.

The final private deployment served web version `e1690ec9-59d9-4335-8a2c-46acea75ae1c` and API version `a2f9b0bf-f422-4887-9a61-bb0eeb3f0529`, each at 100% traffic. The provider's module byte hashes matched the archived US3 source plus the recorded overlays. All 55 directly served static files matched their local hashes in the 65-file build manifest. The API used its isolated storage and rehearsal mailbox. The web Worker had no explicit CPU override.

On this pair, all 46 GET and HEAD alias requests redirected once with HTTP 308 to the canonical path and original query, then returned HTTP 200. Each HEAD body was empty. All eight routes had distinct titles and descriptions, and the filtered Family Portfolio showed 18 figures. After warming the cache, a conditional fixture edit appeared in the Family photo's visible alt text and embedded publication within 10,548 ms. Restoring the original took 20,362 ms. A synthetic quotation appeared in script-free Home and its embedded publication within 20,254 ms and disappeared from both within 20,322 ms of withdrawal. The private database readback verified the original alt text and testimonial count.

All 110 Portfolio and SEO browser checks passed on the final branch build across the five Chromium, Firefox and WebKit projects. Each verified script-free and hydrated content, portrait withdrawal after a stalled refresh or return to a suspended tab, private sitemap exclusion, and recovery after a failed publication read. `pnpm check` passed formatting, lint, type checking, 1,015 tests and the production builds. One opt-in diagnostic was skipped. The source privacy scan passed across 660 files.

#### T062 · Owner publication on the optimized renderer, December 3 UTC

All 85 local browser checks passed on desktop and mobile Chromium, desktop Firefox, and desktop and mobile WebKit. Each project exercised two independent client shares, revocation, category renaming, withdrawal and re-offering, failed or stale saves, explicit retry and an independent visitor's view of the committed publication. The real local API handled the owner saves. The Worker audit assertions checked the action, outcome and request ID and excluded submitted content from failure records.

The table shows the slowest observation across the five projects for each edit, measured from immediately before Save. The fresh visitor loaded raw HTML with scripts disabled. The already-open visitor advanced one 25-second refresh on the controlled browser clock. All edits met the 60-second deadline.

| Owner edit | Fresh script-free page (ms) | Already-open visitor (ms) |
| --- | ---: | ---: |
| Home introduction, service area and selected hero | 254 | 25,348 |
| Clear the Home hero | 343 | 25,421 |
| Social links | 274 | 25,346 |
| Page descriptions | 263 | 25,311 |
| Publish a testimonial | 217 | 25,261 |
| Remove a testimonial | 254 | 25,263 |
| Category withdrawal and rename | 229 | 25,264 |
| Re-offer a category | 227 | 25,240 |
| Newborn page copy | 226 | 25,218 |
| Family page copy | 190 | 25,189 |
| FAQ | 340 | 25,395 |
| Pricing | 219 | 25,237 |

The local release inventory exercised all 24 JSON GET operations with 200 synthetic clients and 60 fixture photos. Each operation passed its response contract on 10 warm-up and 100 measured requests at concurrency five. The p95 elapsed times were 55.66 ms for `/admin/categories`, 54.75 ms for `/admin/testimonials` and 51.22 ms for `/admin/site-content`. The highest p95 was 208.18 ms for `/public/001/bootstrap`, within the 500 ms limit. With the private T050 CPU cohort and these owner-publication checks complete, T033, T041, T050 and T062 satisfy automated Checkpoint B. T075 tracks the participant walkthrough.

### T079 · Controlled mail trials, December 2

The controlled trial fixture ran the two start orders against its unguarded mode action. In both orders the second run became active while the first still considered itself active. The ownership assertion expected the second run to wait and failed twice. The test used isolated state and the synthetic mailbox. These results establish the behavioral failure before implementing the shared runner.

With the runner in place, 39 controlled cases passed. A separate regression first reproduced cross-run reuse of a mailbox case ID. The runner now reserves each case ID in private storage before enabling a trial. They cover both trial orders, a restart after delivery with a lost acknowledgement, repeated tester observations, interrupted off cleanup, immutable result conflicts and recovery without another send. For both trial kinds a receipt at the request start or exactly five minutes later qualified. A receipt one millisecond before the start or one millisecond after the deadline failed the cohort. Direct API dispatch, an incomplete roster, an incorrect sender or mailbox and an inquiry field mismatch each produced zero qualifying results.

Three local R2 integration checks passed. Conditional writes rejected stale ownership even after the target returned to idle. A held configuration edit drained before the new hold became ready, and a restarted reader saw the same hold. The private HTTP operator accepted observations from assigned testers and exported a single ten-case result after verifying off.

Chromium desktop and mobile, Firefox desktop, and WebKit desktop and mobile each submitted ten cases through the actual Contact form. Every browser project recorded ten distinct response request IDs and ten controlled mailbox arrivals. The test checked all six submitted fields, sender, destination, reply address and the five-minute interval for every case. T079 is complete.

T080 has a tested runner, private recovery store, operator endpoint and a manual GitHub workflow. The remaining integration is the live-mail target control binding, including the actual Settings, sender and deployment write paths and browser-backed dispatch and reconciliation. The operator tests supplied that binding with a controlled provider. No live trial was dispatched.

### T080 · Private target integration, December 2

The protected operator now binds a target control Worker. It reads the web version from the served Contact document, the API version from Worker version metadata, the effective mode from the authenticated session-share route and the sender from Gmail's verified send-as configuration. The version pair selects the registered upload manifests. The browser submits the candidate form through the private web and API service bindings. Both the authenticated Settings route and activation of a staged sender or deployment version participate in the recovery bucket's configuration hold.

| Regression and command | Observed before correction | Verified with the controlled sender |
| --- | --- | --- |
| Held Settings write · `pnpm exec vitest run apps/api/tests/config.test.ts -t "private trial hold"` | The owner PUT returned 200 during the hold. | The PUT returned 503 before sender lookup and succeeded after release. |
| Interrupted before API admission · `pnpm exec vitest run apps/api/tests/live-mail-trial-target.test.ts -t "before API admission"` | Recovery returned an unknown outcome when the request had yet to reach the API. | Recovery closed the admission. A delayed submission returned 409 with zero sends. |
| Corrective deployment · `pnpm exec vitest run apps/api/tests/live-mail-trial-target.test.ts -t "original version can be restored"` | The configuration hold rejected restoration of the failed owner's original API version after off cleanup. | The hold blocked a change while on and a different version while off. The original version was restored with the hold intact. |

The private verification adapter completed ten distinct cases across two designated synthetic addresses. One response and its R2 acknowledgement were lost after provider acceptance. Recovery matched the recorded issuance in D1, the cohort counted exactly ten sends, and replay returned the same passing result after verified off cleanup. An incorrect verification mailbox produced zero sends. An accepted inquiry whose browser observation was lost produced one send and a failed cohort. The sender and deployment tests each interrupted the provider acknowledgement and verified a single version activation across recovery.

All ten browser checks passed across Chromium desktop and mobile, Firefox desktop, and WebKit desktop and mobile. Each project exercised the private browser transport and also matched ten form submissions to ten synthetic mailbox arrivals. Wrangler packaged all four configurations in dry runs. In a local multi-Worker run an actual service binding returned the candidate API version, the control Worker refused a hold from an unregistered owner and the unconfigured operator returned 503. The workspace check passed formatting, lint, type checks, 1,002 tests and all builds. One test was skipped. The privacy scan checked 652 files with zero blocked.

The December 2 read-only Cloudflare inventory returned ten Workers and zero Pages projects. None of the ten Workers had a `TRIAL_TARGET`, `TRIAL_CONTROL` or `API_CONTROL` binding. The acceptance API `radiant-images-api` had the Gmail credential binding and used `radiant-images-recovery`. The web Worker `radiant-images-web-rehearsal` called `ri-private-candidate-qa1127-api`, whose mail service was `ri-private-candidate-qa1127-mailbox`. The dedicated T080 target was absent. GitHub listed only the `branding-production` environment and the trial workflow was absent from `main`. Validation used local isolated resources. No hosted deployment, Gmail trial or policy publication took place. T080 remains open for hosted setup. T072 awaits Rebekah's approval of the Gmail-use sentence. [Private target setup](./quickstart.md#connecting-the-private-mail-target)

#### Dedicated private T080 target

On December 2, the dedicated Cloudflare deployment used four Workers. Cloudflare reported one version serving 100% of traffic for each.

| Worker | Active version | Verified binding |
| --- | --- | --- |
| `ri-t080-live-mail-web` | `0826262b-b091-4160-88f3-e9670b6f632e` | Static assets and the dedicated API |
| `ri-t080-live-mail-api` | `02825544-c054-4919-9061-ee18712f06e6` | D1 `ri-t080-live-mail` and R2 `ri-t080-live-mail-media` and `ri-t080-live-mail-recovery` |
| `ri-t080-live-mail-control` | `16af4667-f690-4c68-93ba-b40f43f77dce` | Browser Run, web, API, the API’s `TrialApi` entry point and recovery |
| `ri-t080-live-mail-operator` | `9b8575f2-7e8e-406f-81bc-99a49cad6768` | Target control and recovery |

Cloudflare reported zero public routes, custom domains, schedules and Worker secret bindings across the four Workers. All four had workers.dev and preview URLs disabled. Both R2 buckets had public access disabled and zero objects. The operator allowlist was empty. The API reported `TRIAL_LIVE_SENDING=disabled`. Configuration generation defaults to disabled, and the trial API requires an explicit enabled value before invoking a sender. Tests for a missing or invalid setting first reproduced a call to the synthetic sender. The corrected cases and explicit-off case each made zero transport calls.

An authenticated Wrangler service binding fetched the deployed Contact form and public bootstrap with HTTP 200. The Contact response header and the private API version method matched the active versions above. A session view with an empty JSON object returned HTTP 404 with `not_available` before input validation, confirming sharing was off. The private operator returned HTTP 503 to a request without credentials. D1 had four migrations, one synthetic client, zero mail rows, zero verification receipts and zero codes. Its sole audit event recorded the denied sharing probe.

Live sending and GitHub dispatch are dormant. A future live cohort requires its approved candidate and roster, protected operator access and sender credentials. T071 and T073 have no new mailbox evidence from this setup. T072 still awaits Rebekah’s wording approval.

The controlled-provider and configuration suites passed 66 focused cases. In the first browser run, eight checks passed, a WebKit desktop cohort timed out and a WebKit mobile synthetic receipt lacked the optional message. Both ten-case WebKit cohorts passed on an isolated rerun with the same code and assertions. All browser submissions used the local controlled mailbox.

An initial concurrent run also timed out in a recovery-rehearsal test. The final standalone `pnpm check` passed formatting, lint, type checks, both builds and 1,006 tests, with one skipped. The privacy scan checked 653 files with zero blocked. T080 is complete under its controlled-sender criterion.

### T071 · Predeclared inquiry cases, December 2

The ten case IDs below identify synthetic inquiries for the candidate Contact form. Each ID goes in the first-name field so the assigned tester can match the corresponding arrival in the designated business mailbox. The runner supplies the same five other synthetic fields for each case. Each started case counts toward the requirement that all ten matching messages arrive within five minutes of submission. Keep rejection and uncertainty exercises separate. [Receipt observation contract](./contracts/README.md#live-mail-receipt-observations)

| First group, in order | Second group, in order |
| --- | --- |
| `t071-20261202-01` | `t071-20261202-06` |
| `t071-20261202-02` | `t071-20261202-07` |
| `t071-20261202-03` | `t071-20261202-08` |
| `t071-20261202-04` | `t071-20261202-09` |
| `t071-20261202-05` | `t071-20261202-10` |

At registration, the cohort had zero live starts and zero observed mailbox arrivals. The studio approved the destination mailbox, the business Gmail sender and exactly ten synthetic inquiries. On December 3 the operator and receipt tester identified the same GitHub account. The operator allowlist contains its verified numeric ID, and all ten cases in the private roster draft have that tester and the approved mailbox profile.

Cloudflare Access protects `trial-operator.radiantimagesct.com` with one Service Auth policy for the GitHub workflow. The service credential expires December 10 at 05:50 UTC. The GitHub environment permits `main` and holds the Access credentials and a separate operator secret. An anonymous POST returned HTTP 401 at Access. A POST with the Access credential alone reached the operator and returned HTTP 403 with the expected refusal. All 55 focused tests passed locally. The workflow PR passed CI and merged at `bbfde823fbc352dca79b4f5c14b28d80a0bf6412`. GitHub activated the manual workflow on `main`. [Workflow PR #4](https://github.com/sg921216/radiant_images/pull/4) · [Passing CI](https://github.com/sg921216/radiant_images/actions/runs/47044795012)

The studio selected `app.radiantimagesct.com` and `api.radiantimagesct.com` as the web and API build hosts. The private controller uses these origins through service bindings, and the managed Turnstile widget is restricted to the web host. Neither application host has a public route. The release archive was built from `d18792eaa8902067add399ae40fb5266b39a6cac` and uploaded as staged versions. The JavaScript entry modules and the web header configuration matched the uploaded bytes on provider readback.

| Archived input | SHA-256 manifest | Staged Worker version |
| --- | --- | --- |
| Web module | `84ce77c3a63d6dd888e56815073ec65bc5be8b5bcc3083b8a25e781c51a89a35` | `e722f434-594f-4c47-8ce3-c0d553c406bc` |
| Static assets, 70 files | `aadb67d848b6478539829b72d25aeb76fd69708d2019dea11e573a48a388610d` | Included with the staged web version |
| API module | `6e328b812d9582e02acceaba67cd74d9179cd3bdcbf86a8f87115da9a8a3d34a` | `4d4ee701-1eff-4023-8909-38d7c7aee2c1` |

After the operator received its deployment token, the protected workflow admitted the registered web version change. Its first three attempts stopped before submitting any deployment. The operator’s November 13 Workers compatibility date rejects `redirect: 'error'` before sending an HTTP request. Using `manual` on the authenticated read and write lets the operator reject redirects without following them. The regression test failed before the change and all 55 focused tests passed after it. Operator version `37b61eaf-f98a-4b41-9b12-897e5bd2c8b0` completed the same registered change on attempt four. The recovery bucket contained one submission record and the completion record. [Protected deployment run](https://github.com/sg921216/radiant_images/actions/runs/47047552929/attempts/4) · [Workers redirect handling](https://developers.cloudflare.com/workers/runtime-apis/request/#redirect-handling)

Cloudflare reported web version `e722f434-594f-4c47-8ce3-c0d553c406bc` serving 100% of the private web target. A service-binding GET to Contact returned HTTP 200, the expected version header and the approved API and Turnstile origins in its security policy. All 60 directly served non-HTML assets matched the archive byte for byte.

On December 3 the studio completed Google consent and designated the same business account as owner of the isolated trial Admin. A read of Gmail’s send-as settings confirmed the approved primary account, sender and profile digest. The private API received the consent grant and owner configuration as Worker secrets. The protected workflow activated owner-setup version `59940b47-f032-4b0b-bc43-efcfbb258732` at 100%. Its module matched the archived API bytes, its database and buckets matched the trial inventory, and live sending was disabled. This version uses the previously registered loopback callback for the owner sign-in. The local Admin login and public bootstrap returned HTTP 200, and an anonymous settings read returned HTTP 401. [Owner-setup deployment](https://github.com/sg921216/radiant_images/actions/runs/47112792750)

The owner signed in and saved the trial settings. Readback found one successful settings save, matching sender and destination profiles, and zero inquiry records. The protected workflow then activated private owner-setup API version `7ea725ba-80e9-40e4-82f8-f0170ca54969` with sending disabled. Its Admin approval covers only the sharing-enabled flag for the registered synthetic client and candidate. Approval expires within one hour or when the owner signs out. [Read-only authorization deployment](https://github.com/sg921216/radiant_images/actions/runs/47115221182)

The registered T071 run `t071-20261203-owner-read` pins candidate `ri-45d6553346fb` to source `45d6553346fb867d1eee51bf4fd3bd9d0b8845c5`. The web, static asset and API manifest SHA-256 digests are `84ce77c3a63d6dd888e56815073ec65bc5be8b5bcc3083b8a25e781c51a89a35`, `f474724c66c441d4f9de23be940a6e23b2f8b8db156cf2ff645859b58471a607` and `db0f7619061ca8f9dd5d267aa6ccc0d07ce835a6fa57f7aacc6929e23cef23d7`, respectively. The protected web deployment succeeded. A service-binding request to Contact returned HTTP 200 with version `d771a907-650a-4763-8c90-26993e3b8a90`. All 60 directly served non-HTML assets matched the 70-file archive. [Private web deployment](https://github.com/sg921216/radiant_images/actions/runs/47115523714)

The authorization regression covered scope, expiry and revocation on logout. The workspace check passed formatting, lint, types and builds, with 1,018 tests passing and one opt-in diagnostic skipped. The privacy check passed.

The owner granted the scoped read on December 3, with expiry at 14:36:23 UTC. The protected workflow activated API version `ae611b88-28d7-49f1-a2d9-493f4fa0cf93` at 100%. The controller verified that sharing was off, both mailbox profiles matched and the registered web and API versions were serving. Both Workers had their public development and preview URLs disabled. [Private API deployment](https://github.com/sg921216/radiant_images/actions/runs/47117631580)

T071 remains open. A read-only check in Cloudflare Browser Run loaded the registered Contact page and Family option. The production Turnstile script returned HTTP 200 and the widget appeared. **Send inquiry** stayed disabled during the 20-second verification check. The browser made zero submission requests. The run remained idle, with all ten cases unused and zero receipts. A live run needs a supported browser operated by the assigned tester. [Cloudflare’s supported browsers](https://developers.cloudflare.com/cloudflare-challenges/reference/supported-browsers/)

The owner approved temporary routes on both candidate hostnames for the assigned tester. Both routes point to the test gateway. One Access application restricts both to the approved email identity and the gateway independently checks the signed Access token. Signed-out requests to each hostname redirected to the organization’s Access login. API preflight allowed credentialed requests from the exact web origin. The candidate API returned to sending-disabled mode during setup. The protected workflow activated the same registered candidate for the tester-operated trial. [Disabled setup](https://github.com/sg921216/radiant_images/actions/runs/47118337590) · [Candidate activation](https://github.com/sg921216/radiant_images/actions/runs/47122466083)

In the isolated browser fixture, Edge opened Contact, forwarded one test submission and observed its HTTP 202 response and request ID. Worker tests verified that preparing a case sends nothing, only the next roster case can be prepared, repeat forwarding is refused, and an accepted request counts only after a matching browser observation. The candidate web and API archives were unchanged. Actual arrivals require separate mailbox evidence.

The protected workflow opened the tester-operated run on December 3. It registered ten cases, held the approved configuration and delegated the Contact submissions to the tester. Immediately after opening, the claim was active with zero cases admitted, zero accepted submissions and zero mailbox observations. The tester’s signed web sign-in was independently verified. [Open the registered cohort](https://github.com/sg921216/radiant_images/actions/runs/47122644204)

On the evening of December 4 (Eastern), the trial ledger still showed ten registered cases, zero admissions, zero accepted submissions and zero observed receipts. D1 contained zero inquiry rows. The previous one-hour approval had expired. The local Admin sign-in again reached Google using its registered loopback callback. The approval endpoint required an authenticated owner. The tester gateway at version `24c0957e-b997-499d-bbfd-01bb4acd0979` pauses the same run for renewal. A read against the serving API confirmed that case 01 was next and needed approval. Signed-out requests on both hosts still redirected to Access.

The owner renewed the read-only approval on December 4 at 7:49:04 p.m. Eastern. The grant expires at 8:49:04 p.m. Eastern (December 5 at 01:49:04 UTC). The controller read the serving API, verified that sharing was off and matched the registered candidate, sender and destination. The tester page reported case 01 ready. At that check the run still had zero admitted cases, zero accepted submissions and zero observed receipts.

The tester connected both hosts and opened case 01. Contact displayed its recovery message while loading form data. The tester gateway and browser observer handled the older bootstrap URL but missed the candidate’s `/public/v1/bootstrap` request. Tester gateway version `f2009341-dab5-49f3-97be-88b8a51160ab` handles both paths. The candidate API returned HTTP 200 with the Family option. An isolated Edge browser retrieved the versioned data with its test session, submitted one fixture inquiry and recorded its acknowledgement. The live API still required Access on a signed-out read. At deployment, case 01 had been opened, with zero live submissions and zero mailbox observations.

The tester submitted case `t071-20261202-01` at 01:01:45.136 UTC on December 5. The browser observed HTTP 202, and its request ID matched the API record. The approved mailbox recorded arrival at 01:01:49 UTC (8:01:49 p.m. EST on December 4), about four seconds after submission. The tester confirmed that the sender, recipient, Reply-To and inquiry fields matched. The protected workflow recorded the receipt, and readback verified its timestamp and all three match flags. At the tester’s break, the trial had one accepted submission and one confirmed receipt out of ten. Case 02 was next. [Case 01 receipt workflow](https://github.com/sg921216/radiant_images/actions/runs/47459374886)

#### T071 · Resuming the original run, December 15 UTC

**December 15 outcome — failed and closed.** The original owner record showed `phase=closing` and `failed=true` at 18:03:38 and again at 18:04:36 UTC. At those checks the claim and configuration hold were present and the result was unsealed. The versions, manifests and delivery profiles matched at readback, and sharing was off. The renewed owner grant was written at 18:01:15.879 UTC with expiry at 19:01:12.739 UTC. The last write to the failed claim was at 18:01:38.535 UTC. The new grant worked at 18:18:49 UTC. These timestamps do not establish what triggered failure. Never replay an accepted inquiry.

At 16:44 UTC the original claim was active. Its ten registered cases, candidate manifests, hold ID, sender and destination agreed with the private registration. One case had started and one matching receipt was recorded. Case 02 had no attempt. Both tester origins redirected signed-out requests to Access. The previous scoped grant had expired. The owner renewed it through 17:46:32 UTC.

The owner confirmed that the GitHub operator service token had expired December 10. The original receipt workflow returned HTTP 401 on [attempt 2](https://github.com/sg921216/radiant_images/actions/runs/47459374886/attempts/2). After the owner changed the duration to one year, [attempt 3](https://github.com/sg921216/radiant_images/actions/runs/47459374886/attempts/3) returned `observed`. Both checks reused the exact existing observation. Neither submitted Contact. At 16:56:59 UTC the owner-authorized API read returned sharing off, the same active claim and hold matched, zero configuration edits were outstanding, and the ledger still had one submission and one receipt. Web and API versions remained `d771a907-650a-4763-8c90-26993e3b8a90` and `ae611b88-28d7-49f1-a2d9-493f4fa0cf93`. The provider expiry timestamp was unavailable to the local operator.

At 17:07 UTC private tester gateway `ri-t071-tester` moved from `f2009341-dab5-49f3-97be-88b8a51160ab` to `651a1883-7dd6-4d01-b47c-e35a8f654786` at 100%. Only the tester's `/trial/steps.js` asset changed. Bindings and runtime settings matched, the web and API candidate versions were unchanged, and both signed-out origins redirected to Access. The [autofill procedure](./quickstart.md#running-the-december-t071-cases-with-autofill) leaves verification and Send with the tester.

The first local browser test opened a blank first name. With the helper, Chromium and WebKit desktop and mobile profiles and Firefox desktop all passed against the local Contact form. The test uses a synthetic operator and a loopback 303 redirect. It checks a single preparation POST, six filled values, no opener, an empty phone field, a disabled Send button and zero inquiry submissions. A separate isolated Edge check of the observer saw one synthetic submission and acknowledgement. These tests do not count toward the live cohort.

The tester confirmed case 02's arrival, sender, destination, Reply-To and form fields. The [case 02 receipt workflow](https://github.com/sg921216/radiant_images/actions/runs/49599843331) returned `observed`. At 17:15:28 UTC the ledger showed two accepted submissions and two matched receipts. The claim, hold, sender, destination and candidate versions still matched, with sharing off. Case 03 was the next unattempted case.

| Case | Request ID | Submitted UTC | Mailbox UTC | Elapsed | Sender, destination and fields |
| --- | --- | --- | --- | ---: | --- |
| `t071-20261202-01` | `f098f180-d11c-4e54-aece-2f03c67db7ed` | 2026-12-05 01:01:45.136 | 2026-12-05 01:01:49.000 | 3.864 s | Matched |
| `t071-20261202-02` | `63b4c928-2f25-4a15-9270-661d9bd39c21` | 2026-12-15 17:10:22.755 | 2026-12-15 17:10:30.000 | 7.245 s | Matched |
| `t071-20261202-03` | `ae9ece9a-4964-4889-ab6b-a1697b6980e5` | 2026-12-15 17:16:11.265 | 2026-12-15 17:16:20.000 | 8.735 s | [Matched](https://github.com/sg921216/radiant_images/actions/runs/49600736322) |
| `t071-20261202-04` | `a3fde92f-5e3c-475b-b207-d38888162a0a` | 2026-12-15 17:20:40.693 | 2026-12-15 17:20:47.000 | 6.307 s | [Matched](https://github.com/sg921216/radiant_images/actions/runs/49602540465) |
| `t071-20261202-05` | `4a2313d9-1499-4e8b-aec6-09cfe9b95543` | 2026-12-15 17:33:26.673 | 2026-12-15 17:33:34.000 | 7.327 s | Matched locally only |
| `t071-20261202-06` | `ecff107e-5619-4676-8c92-c8b13265ba96` | 2026-12-15 17:44:33.946 | 2026-12-15 17:44:41.000 | 7.054 s | Matched locally only |

At 17:27:48 UTC cases 01–04 each had one accepted submission, one saved receipt and three true match flags. All four were within the five-minute window. Cases 05 and 06 each returned HTTP 202 once with the browser request ID and submission time matching the server record. Neither has an official mailbox observation. Cases 07–10 had no admission, dispatch reservation or observation.

The [offline checker](./quickstart.md#reviewing-the-remaining-messages-together) compared the two original messages for 05 and 06 with their respective submission times. Both matched the approved sender and recipient profiles, Reply-To, subject, case ID and all six body fields. The receiving server reported arrival to the second. Elapsed times use the recorded millisecond starts. Both were within five minutes. The local results have no effect on the four official receipts. No raw originals, addresses or headers are included in this record.

**Recovery completed.** All prior workflows had stopped and the authorized operator verified that the six browser acknowledgements matched the six settled HTTP 202 responses. The [protected recovery](https://github.com/sg921216/radiant_images/actions/runs/49613425751) reached the operator with the renewed service credential. At 18:19:43.618 UTC the operator recorded `failed`, six dispatches, four official matches and sharing off. The workflow exits with code 1 for that result. Readback verified the original roster, the same six request IDs, four unattempted cases, unchanged serving versions and delivery profiles, sharing off, no active owner, no hold and zero edits. The [disabled setup restoration](https://github.com/sg921216/radiant_images/actions/runs/49613837149) succeeded. A separate version check confirmed API `7ea725ba-80e9-40e4-82f8-f0170ca54969` and the original web version. No new inquiry was sent during either operation.

In isolated tests the same six dispatches and four recorded receipts survived expiry and renewal of the owner approval while the run was active. The runner recorded the other two receipts, resumed at case 07 and passed with ten total sends. A separate simulated failure during candidate verification left the claim closing. The runner refused case 07 and rejected the missing observations before recovery. Both recovery and reopening returned the failed outcome. A four-case replacement roster was rejected. All 66 focused tests passed. T071 still requires a fresh authorized ten-case cohort with distinct case IDs and a new run ID.

The synthetic review initially failed to read the original MIME messages or qualify six pending cases alongside four recorded receipts. Ten focused tests passed after implementation, including malformed timestamps, address and body differences, duplicate requests and mismatched candidates. A separate browser test found a read-only paste field and a blocked link from another site. After correction all five browser profiles passed multi-file selection, paste, duplicate detection, temporary reset, local-only request checks and denial of cross-origin review requests. The privacy scan blocked zero files across the three browser runs, including the failing one. No live mailbox observation was inferred from a test fixture.

The local run before the offline comparison change passed formatting, lint, types, 1,039 tests and both builds. The separate opt-in diagnostic is excluded from the default test count. The production dependency audit was clean. The offline comparison initially failed to handle verified starts without a live read. The corrected checker passed all 12 focused tests. All five browser profiles then confirmed that the two successful local matches and four official receipts remain distinct after a reload and that the stopped run never offers acceptance.

#### T071 · Additional field coverage, December 15

The [four additional scenarios](./quickstart.md#field-checks-for-the-remaining-four-scenarios) use isolated form submissions and a controlled mailbox. They do not change the original live roster or its six results. The private bootstrap offered Family, Maternity and Newborn, Studio and Outdoors, and all three referral choices used here.

The initial receipt parser rejected the 18-field Maternity message because it expected a six-field Family message. The checker now compares each case with its own subject and exact field list. Changed, missing, duplicated, extra and reordered lines fail. Reports identify mismatched fields by predefined label. The tests cover leading zeros, both numeric limits, the two-line request, a past and future due date, and omission of inapplicable phone and child details. All 76 focused tests passed. The original six results remain unchanged.

The isolated browser tests opened the real Contact form from the private tester fixture. They verified autofill, checked that no send occurred before test verification and the explicit submit step, then matched a single request with one controlled email. Cases 07–10 respectively carried 16, 18, 15 and 18 fields. All expected fields matched. Verification data and internal category IDs were absent. A separate browser driver initially lost the session selection when selecting before entering contact details. It now fills the contact details first and verifies the selected category before submitting. The private API remains in the sending-disabled configuration. No live trial was opened for these checks.

The final browser run passed all 45 checks across Chromium desktop and mobile, Firefox desktop and WebKit desktop and mobile. This included the tester-controlled form, the basic and full examples through the separate browser driver, the ten-message controlled cohort and the local receipt review. Type checking, lint and formatting passed. At 18:34 UTC both temporary trial hosts redirected signed-out requests to Access. The operator and tester changes for the four new scenarios were tested locally. The live candidate was unchanged.

#### T071 · Fresh inquiry cohort, December 15

**Passed and closed.** The assigned tester inspected and accepted all ten results. All ten distinct Contact requests returned HTTP 202 and matched a single mailbox original within five minutes. The shortest delivery took 5.691 seconds, the longest 7.961 seconds and the mean 6.847 seconds. No cases were rejected, uncertain or resent. Both December rosters are closed.

The owner authorized a new ten-case tester-operated run on the same private target. Run `t071-20261215-fields` used the original candidate `ri-45d6553346fb`, the same pinned manifests, approved delivery profiles and assigned tester. Only the tester completed verification and chose Send. These IDs were declared before any new submission. No December 2 case, request or receipt counted toward this run.

| First group, in order | Second group, in order | Second group expectation |
| --- | --- | --- |
| `t071-20261215-01` | `t071-20261215-06` | Family, email, 6 fields |
| `t071-20261215-02` | `t071-20261215-07` | Family, call, 16 fields |
| `t071-20261215-03` | `t071-20261215-08` | Maternity, text, 18 fields |
| `t071-20261215-04` | `t071-20261215-09` | Newborn, email, 15 fields |
| `t071-20261215-05` | `t071-20261215-10` | Newborn, call, 18 fields |

The first group used the six-field Family email example. The [field checks](./quickstart.md#field-checks-for-the-remaining-four-scenarios) define the four extended cases. The trial required one matching browser acknowledgement per case, a matching mailbox receipt within five minutes and continuous control of the same configuration with sharing off. The read approval covered this run only.

The private registration succeeded after checking the prior failed result, the ten unused IDs, unchanged candidate manifests and delivery profiles, an idle owner record and the disabled setup API. Operator version `a8c08184-11dc-485c-a16f-ea8c672dd6b8` and tester version `0b9e089c-ba17-4450-90ac-ca5cf17cf504` each served 100% of their private traffic. Only the run ID changed among their bindings. Both signed-out hosts still redirected to Access. At 18:48:23 UTC the registered roster had zero admissions, starts and receipts. Activation was waiting for the new owner grant.

In an isolated test a temporary failure reading the sender profiles initially closed an active trial. The tester now retries the individual read once on an explicit transient network error. It never retries a form submission. On a successful retry the test observed one admission, the original hold, and zero sends. A returned profile mismatch still invalidated the run. Expiration or revocation of the owner read pauses the active tester until the owner renews. The six-submission renewal test confirmed the original requests survive that pause. All 80 focused tests passed. These tests demonstrate recovery for the covered conditions. The cause of the earlier live failure remains unconfirmed.

The read grant was due to expire at 19:49:44.605 UTC or earlier on sign-out. The [candidate activation](https://github.com/sg921216/radiant_images/actions/runs/49619732316) succeeded. The operator checked the manual submission binding, approved delivery profiles, served candidate and sharing off before [opening the new roster](https://github.com/sg921216/radiant_images/actions/runs/49619868474). The initial active readback had an intact hold, zero admissions, zero starts and zero receipts.

| Case | Request ID | Submitted UTC | Mailbox UTC | Elapsed | Result |
| --- | --- | --- | --- | ---: | --- |
| `t071-20261215-01` | `68d2cc3e-f692-492d-a125-d92883908ca4` | 2026-12-15 18:51:33.647 | 2026-12-15 18:51:40.000 | 6.353 s | Recorded · 6 fields |
| `t071-20261215-02` | `0a3fc2aa-1b73-4612-ba0b-f59526a3eead` | 2026-12-15 18:53:46.039 | 2026-12-15 18:53:54.000 | 7.961 s | Recorded · 6 fields |
| `t071-20261215-03` | `a015e5b5-f0db-4d66-bad0-3a7cf121c241` | 2026-12-15 19:00:01.849 | 2026-12-15 19:00:08.000 | 6.151 s | Recorded · 6 fields |
| `t071-20261215-04` | `86c9be0f-3b3e-4366-b105-437b6045ec6f` | 2026-12-15 19:07:48.130 | 2026-12-15 19:07:55.000 | 6.870 s | Recorded · 6 fields |
| `t071-20261215-05` | `e80d3588-ab5f-49de-ba1b-54b187884863` | 2026-12-15 19:08:26.532 | 2026-12-15 19:08:33.000 | 6.468 s | Recorded · 6 fields |
| `t071-20261215-06` | `08ff5396-86ed-4c57-8608-9d5e69a76d8f` | 2026-12-15 19:27:09.188 | 2026-12-15 19:27:17.000 | 7.812 s | Recorded · 6 fields |
| `t071-20261215-07` | `66536c6d-c552-4c49-a062-dfe0c5ea55ea` | 2026-12-15 19:28:07.309 | 2026-12-15 19:28:13.000 | 5.691 s | Recorded · 16 fields |
| `t071-20261215-08` | `50db21de-7d2b-4be0-92d6-279b7ebcae5c` | 2026-12-15 19:29:53.613 | 2026-12-15 19:30:01.000 | 7.387 s | Recorded · 18 fields |
| `t071-20261215-09` | `c727dea4-6c7e-4721-b1c4-1999975c3c62` | 2026-12-15 19:30:40.463 | 2026-12-15 19:30:48.000 | 7.537 s | Recorded · 15 fields |
| `t071-20261215-10` | `9569dd8e-020d-4521-99dd-118536612c25` | 2026-12-15 19:31:23.761 | 2026-12-15 19:31:30.000 | 6.239 s | Recorded · 18 fields |

Across 103 expected field values and 77 omitted fields, each message matched the independent case definition. From, To, Reply-To, subject, exact plain-text body and delivery window matched in all ten cases. The last four included the conditional phone, due date and children’s fields, leading postal zeros and a multiline special request. The checker found no duplicates, extra or unreadable originals in the final batch.

After tester acceptance, ten protected receipt workflows succeeded. At 19:35:09 UTC, readback matched every request ID, delivery time and sender, mailbox and field flag to the approved batch. Receipt workflows in dispatch order were [1](https://github.com/sg921216/radiant_images/actions/runs/49628819028) · [2](https://github.com/sg921216/radiant_images/actions/runs/49628824903) · [3](https://github.com/sg921216/radiant_images/actions/runs/49628829773) · [4](https://github.com/sg921216/radiant_images/actions/runs/49628835719) · [5](https://github.com/sg921216/radiant_images/actions/runs/49628842702) · [6](https://github.com/sg921216/radiant_images/actions/runs/49628850306) · [7](https://github.com/sg921216/radiant_images/actions/runs/49628857081) · [8](https://github.com/sg921216/radiant_images/actions/runs/49628863950) · [9](https://github.com/sg921216/radiant_images/actions/runs/49628870984) · [10](https://github.com/sg921216/radiant_images/actions/runs/49628877075).

The [protected finish](https://github.com/sg921216/radiant_images/actions/runs/49629106292) sealed a passing result at 19:35:58.408 UTC for the run that opened at 18:51:06.060 UTC. The private record at `live-mail-trials/live-mail-trial/runs/t071-20261215-fields/result` contains the verified sender and destination profile IDs, all candidate manifests, starts and observations. The release evidence validator accepted all ten. Start and end modes were off, and the claim and settings hold were released. After the [private API restoration](https://github.com/sg921216/radiant_images/actions/runs/49629295415), the same result passed another read at 19:36:58 UTC. The sending-disabled API version `7ea725ba-80e9-40e4-82f8-f0170ca54969` served 100% of private API traffic. This evidence applies to the verified candidate and profiles only.

**Checks during the run**

At 19:13:56 UTC, the operator verified the [registered web, static asset and API manifests](#t071--predeclared-inquiry-cases-december-2) against the live trial plan. All three hashes and both serving versions matched. The approved sender and destination profile IDs matched under the original hold and sharing remained off. The first five cases each had a distinct browser observation, the same request ID in the API and HTTP 202. All five matched the configured addresses, Reply-To, subject, six expected fields, omitted optional fields and delivery window. The trial held zero official receipts pending the tester’s combined review. The tester reported the scheduled pause for case 06, which opened at 19:18:27.532 UTC.

Case 03 initially had no readable arrival in the checker. A synthetic regression reproduced Yahoo’s internal delivery format. The checker now recognizes the mailbox identifier on that final delivery hop and rejects unrelated hosts and earlier relay timestamps. Rechecking the same saved original matched in 6.151 seconds without a second send. All 81 focused tests and five browser review checks passed.

During the trial, the tester page showed the completed count and identified the next case in the first-name field. A local browser test reproduced the ambiguity after three submissions. The revised local page labels both the status and the button with the ready case number. All 30 autofill checks and 30 controlled browser checks of delivery, field limits and error handling passed across five browser configurations. No live deployment was changed for this UI test.

The workspace suite passed 1,056 tests. The opt-in diagnostic also passed when run separately. Formatting, lint, type checks and the repository privacy scan passed. The browser report scans found no blocked artifacts.

### T072 · Approved Gmail-use wording, December 2

Rebekah approved this replacement sentence under “Google sign-in and Gmail access” on December 2, 2026.

> The owner authorizes `gmail.send` so the application can use the connected business Gmail account to forward inquiries, send owner-initiated client messages and questionnaire invitations, and send verification codes that clients request for their own shared session links.

The branding regression test failed against the November 17 policy on both the sentence and the date. All 11 branding tests passed after updating the copy and date. The branding build, Wrangler upload dry run and six local browser checks passed. A SHA-256 comparison of the 12 generated files showed that only `privacy.html` changed. [Branding PR #3](https://github.com/sg921216/radiant_images/pull/3)

The PR’s Quality check failed during the dependency audit. The production dependency audit passed. The development audit reported `cross-spawn@7.0.6` and `ws@8.21.0` from the same lockfile as `main`. [Quality run](https://github.com/sg921216/radiant_images/actions/runs/46996933174)

The 002 branch now includes the approved wording, date and regression test. Its generated `privacy.html` matches the approved PR build byte for byte. The test failed on the previous sentence and date, then all 11 branding tests and six local browser checks passed. The feature branch pins ESLint’s `cross-spawn` to 7.1.1 and Miniflare’s `ws` to 8.23.1. A frozen install succeeded, both dependency audits reported zero vulnerabilities and Wrangler’s branding upload dry run passed. The full `pnpm check` passed formatting, lint, types, both builds and 1,006 tests, with one skipped.

The public policy returned HTTP 200 with the November 17 wording at 23:39 UTC on December 2. T072 stays open until the published page shows the approved sentence and date, and the reviewer has been notified if Google’s review is still open at publication.

The branding PR received the two dependency fixes in `642b42f`. The production and development audits passed. All five browser projects then failed the Contact test because its preferred day was fixed at December 1. At `3b862b7` that fixture chooses a date seven days ahead. The same test passed on all five local browser projects. [Quality run](https://github.com/sg921216/radiant_images/actions/runs/47037263226)

On December 3 the studio confirmed that Google's data-access review is still open. Notification in the existing reviewer thread remains a separate step after publication.

The corrected PR passed Quality and merged into `main` at `ca225a7d459f22d5dba96ef4154bcae5c853ad4a`. The branding workflow published the change successfully. An independent public GET on December 3 returned HTTP 200 with the full approved sentence and “Last updated December 2, 2026.” T072 remains open for the reviewer notification. [Passing PR checks](https://github.com/sg921216/radiant_images/actions/runs/47039924383) · [Branding deployment](https://github.com/sg921216/radiant_images/actions/runs/47042539873) · [Published policy](https://radiantimagesct.com/privacy)

### T078 · Holding a single authenticated client date edit

Before the fixture change, the ordinary owner PUT on both 001 and V1 returned success and the subsequent owner GET read January 3 while the requested hold was outstanding. The expected date was January 2. The private Workers binding test also observed the new date before release.

The same tests now read the original date after the tester confirms arrival at the D1 batch. An unrelated client's PUT completes during the hold. A release for a different operation is refused. Releasing the selected operation allows one acknowledged change, and the success audit contains the request ID from that response. A second release is refused. The private Workers integration also verifies that only the tester facet can release the hold. The production API dry-run module and bindings contain no write-barrier endpoint, header or fixture service.

| Local verification | Result |
| --- | --- |
| `pnpm exec vitest run --project api apps/api/tests/recovery-rehearsal.test.ts -t "the selected owner date edit"` | V1 red then green on migrations through 0004 |
| `pnpm exec vitest run --config scripts/cloudflare-recovery-rehearsal/legacy-write.config.ts` | 001 red then green on migrations 0001–0003 using application revision `bfed491b7ad99422e07d10e144a664737dfddd3a` |
| `pnpm exec vitest run scripts/tests/rehearsal-bindings.test.ts` | Private service binding red then green in local workerd |
| `pnpm --filter @radiant/api build` | Production entry point bundled successfully. Scanned the emitted JavaScript for the control path, operation header and fixture service binding. |

### T064 · Local release acceptance, December 3 UTC

The original performance fixture omitted the identifiers required to address 200 independent clients. The fixture test first failed on that omission. Each session operation now uses 110 distinct synthetic clients, with ten warm-ups and 100 measured requests in groups of five. Each verification redeems its own code. Each forget invalidates its own grant, and a subsequent view requires verification. All measured operations passed their OpenAPI response checks. The highest p95 among 24 JSON reads was 156.61 ms. Session view, verification and forget p95 were 40.79, 42.94 and 36.35 ms. All 20 mobile inquiries reached the synthetic provider acceptance screen within 933 ms. [Per-route results and runner](./evidence/t064-local-20261203.json)

The first five-visit profile exceeded the 3,000 ms median on all three service pages and Portfolio. Portfolio also exceeded the 2,500 ms LCP limit. After narrowing public imports, prioritizing the first gallery image and sampling the enabled menu at animation-frame frequency, a fresh set of five cold visits passed on each of ten routes. Median usable time was 2,748 ms for the 60-image Portfolio and 2,215 ms for the remembered session. These timings use the synthetic photo set and local Workers. T068 still requires the specified production-representative measurements.

Automated accessibility checks passed on the public pages, owner content editors, questionnaire and client detail in desktop Chromium. The session diagnostic test first detected readable summary values in a retained attachment. The normal reporter sanitizer now removes those fields along with the shared link, code and remembered credential. The same test passed, as did the artifact scans for the first run, cold repeat and session confirmation. Physical-device and participant observations remain open under T067 and T075.

### T063a–b / T065a–b · Local release preparation, in progress

The gate tests first accepted a missing 002 list, colliding task IDs, incomplete lettered tasks and changes to qualified artifacts or delivery evidence. The tests now check both lists independently. The normal preparation command compares the API modules, web modules and static assets with the saved T071 and T074 evidence, and checks the sender and destination profiles. An additional failing case showed that receipt counts alone allowed missing, duplicated or late arrivals. Preparation now checks each recorded inquiry submission and matching receipt. The generated private-by-default configurations use the archived files and bind the web Worker to the selected API. Historical serving evidence, the coordinated target workflow and its deployed rehearsals remain open.

With both task lists checked in an isolated fixture, both sharing modes initially accepted the current open exposure inventory. Preparation also accepted fabricated closures with a missing permission review, a short soak or renewed service. The same tests now refuse each case. A complete fixture records its exception separately from a measured deadline. Pinned Wrangler dry runs of both generated configurations reproduced the entry module and a nested ES module byte for byte in the multipart upload. These were local preparation checks.

### T063f / T065f · Local description preflight, December 15 UTC

The original archive check accepted a default and saved override with equivalent wording. Subsequent failing tests showed missing drain information, a retained row and a change of closure during the read also needed checks. The release fixture now reads the eight packaged HTML descriptions, including entity-encoded text, and checks the target overrides with the shared comparison. Whitespace, case and Unicode variants produce both page keys. Distinct copy and a verified 0003 database with no V1 table pass. Missing rows, unreadable evidence, outstanding work, an open host and stale or changing closure fail.

In a synthetic SQLite rollback, the new Home default allowed the prior Home copy as a Family override. The fixture resumed internal writes, saved that copy and simulated a 503 private probe. Restoring the prior archive left the saved row intact. The preflight refused recovery with `home` and `family` while both host blocks remained in the fixture. Clearing the override and taking a new snapshot under a fresh pause allowed the check to pass. This closes the local T063f tests. The later T065f check below covers the release owner's resume transition. The hosted T076f rehearsal remains open.

The same read-only preflight passed with all eight HTML files from the local production build and a synthetic empty 0004 override row. Substituting the packaged Home wording for Family produced both conflicting page keys.

### T067 / T069 · Browser and pricing verification, December 3 UTC

All 40 selected checks passed across desktop and mobile Chromium, desktop Firefox and desktop and mobile WebKit. They cover automated WCAG checks on the public and owner routes, private summary and questionnaire, keyboard navigation, private diagnostics, security headers and overflow at 320, 768 and 1280 px. The two-stack isolation check passed. Eight desktop/mobile Chromium checks passed for the sender-evidence Settings journey, service pricing, owner publication, browser print and downloadable PDF. Visual inspection of the three-page printout and three-page download found one service per page, readable package and price, matching revision footers and no clipping. Physical devices, representative screen readers and prior major browser versions still need observations.

The isolated diagnostic exercise produced the expected failure twice. The outer test verified the failed step in the trace viewer, the screenshot mask at the field coordinates and the artifact scan. The ordinary suite passed 1,017 tests and skipped this opt-in test, which passed separately. Formatting, lint, types and both production builds passed. Both dependency audits reported zero vulnerabilities. The GitHub workflow now runs the opt-in diagnostic explicitly, Chromium smoke on PRs and pushes, and the release inventory in the nightly and release matrix.

The first full Chromium smoke run passed 22 of 24 checks. Adding the sharing panel had made the existing owner's checklist assertion match two live regions. Scoping the assertion to the visible checklist acknowledgement fixed the failure on both devices. A fresh run of all 24 smoke checks then passed.

### T067–T069 · Local release checks, December 15 UTC

The [local measurements](./evidence/t068-local-20261215.json) include the runner, complete release inventory, all 20 synthetic inquiry timings and five cold visits per route. All six performance checks passed on Chromium 159.0.8154.6. At concurrency five with ten warm-ups and 100 measured requests per operation, the highest of 24 GET p95s was 215.26 ms for `/admin/checklist`. Independent session view, verify and forget p95s were 41.99, 52.71 and 29.81 ms. The slowest mobile inquiry reached visible synthetic acceptance in 1,459.28 ms. Median cold usability was 2,768.88 ms for the 60-photo Portfolio and 2,486.13 ms for the verified summary. JavaScript and above-fold images stayed within the release budgets. These samples use synthetic photos and a deterministic verification adapter. Both device classes have insufficient field data.

All 20 accessibility and security checks, 24 Chromium smoke checks and the independent two-stack isolation test passed. The opt-in diagnostic passed separately. The privacy scanner blocked zero files across the local browser reports, including the failed autofill runs. The production audit found no vulnerabilities. The development audit reported one low-severity finding and none at moderate or higher severity.

A full parallel run timed out on the existing 40-megapixel progressive JPEG fixture after five seconds. Its standalone test passed in 1.56 seconds. Only that test's timeout increased to 20 seconds. Its dimensions, sampling, validation and product limits are unchanged. The subsequent `pnpm check` passed formatting, lint, types, 1,025 tests and the production builds. The one skipped diagnostic passed in its own opt-in run. The repository privacy scan blocked zero of 676 files.

T067–T069 remain open for physical devices, representative screen readers, current and previous browser coverage, privately deployed CPU and usage measurements, approved photo inputs and the complete release CI run.

### T075 · Private Checkpoint B deployment, December 3 UTC

Both Workers were built from Checkpoint B revision `85cc63a13049038ffa9eb57d2642c7d829b7da29`. The deployed modules matched the exact archived upload bytes. Each version served 100% on the existing private `qa1127` target.

| Worker | Serving version | SHA-256 of module bytes |
| --- | --- | --- |
| Web | `42ab032d-42d3-45ed-a903-7924dfa94a9f` | `9b29d89091daf1aecfa8121474b5a0bea7e78af6af539c77898e500034267b8c` |
| API | `8f780222-3369-4b00-83ea-7f61c890d9fc` | `e6f526db889e33f5f2b47fbd79c50f10b695da6f99bf2ea378651964f414ce97` |

The 69-file static manifest digest was `600b1cf3acc8d3163c44a942fe94669329b02c3bf6a36614fd1444327f434b2c` using sorted relative path, tab, file digest and LF. All 59 directly served non-HTML assets matched the archived bytes. The remaining inputs were HTML and the header configuration. Home, Portfolio and the public bootstrap returned HTTP 200 through private bindings. The unauthenticated Admin read returned 401. The API had migration 0004, sharing enabled and its synthetic mailbox binding. Neither Worker had a public subdomain, preview URL, custom domain or zone route.

The hosted API allowlists a synthetic owner and has no Google sign-in credentials. An authenticated owner edit, separate visitor observation, fixture restoration and the unassisted owner and visitor cohorts remain outstanding. Zero participants have started in this run. T075 remains open.

#### T075 · Private owner publication smoke, December 15 UTC

The December 3 pair above still served 100% on each Worker. The archived module hashes matched, the API's D1 binding matched the isolated `qa1127` database with migrations 0001–0004, and the deployed version reported sharing on and the run's synthetic mailbox. A signed-out site-content read returned 401.

In Chromium 159.0.8154.6, two fresh contexts reached the deployed Workers through private service bindings. Only the synthetic identity provider was substituted. The owner redeemed a one-use synthetic grant through the deployed callback and exchange. A second, signed-out visitor had Home open before the save. From the Save Home action, the changed service area became visible in 22.775 s and the restored value in 24.551 s. Both PUTs returned 200. After restoration, reloaded Admin and the stored introduction, hero and service area matched the original fixture. Sign-out returned 204 at the end of the check at 16:48:29 UTC.

This completes the automated deployment smoke. Zero human participants were counted. T075 still requires the unassisted owner walkthrough and the first-time visitor cohort on this pair. T074 remains pending.

### T063 and T065 · Local release checks, December 15

These results use synthetic inputs and local Workers, D1 and R2. No studio deployment, traffic change, live send, owner approval or hosted rehearsal is included.

| Test | First failing observation | Result after the change |
| --- | --- | --- |
| T063a · Serving history and predecessor | With both checklists closed, both modes accepted a different target history and an unresolved interval. A soak could include time before cache clearance. The ordinary gate rejected a valid 001-only update for open T074 and otherwise ignored mismatched rehearsal data. | The package check compares the independent serving record. Unknown intervals and short or interrupted soaks block V1. A private interval needs routing evidence. Both initial and installed 001 fixtures require T076a/b/c/k for the same package and tooling. Only the initial path requests an API upload. |
| T063a · Opening | The original qualification accepted a changed deployed sender, destination, version or artifact. The predecessor gate ignored a portrait on the archived feed and an unverified handoff. | The private check refuses mismatches in either mode, while a matching observation uses the production version IDs. The predecessor check validates both six-field responses, approved photo IDs, clearance and sole service. Only the external result supplies a start time. |
| T063b · Ownership | Both deploy workflows could start independently. The baseline allowed another release to prepare mutations on an occupied target. A restored target could open with an unknown purge result. | The local runner exercises competing claims, lost provider replies, transfer to the coordinator, stale conditional writes, restart, failed external checks and rollback. Every excluded key needs verified purge or expiry. The same release retains control until both expected versions pass. |
| T063c · Pause | Staging could proceed with incomplete legacy outcomes. An active and queued job left zero durable entries. Both cron events still wrote recovery objects while paused. After the private pause worked, a delayed request from the prior owner returned 200. | Staging requires terminal records for the declared legacy inventory. The named private entry point rejects stale authority, and the new owner can pause. Running and queued jobs drain under one ID. Restart, status-only access, missing authority, corrupt state and explicit resume were exercised. |
| T063d · Capture and interrupted saves | On both schemas the original backup call wrote an object before the held authenticated save committed. The success audit used an unrelated ID. A stopped and a committed save had no recovery operation. | The admitted save survives coordinator eviction. No backup or bookmark starts during the drain. The selected client's saved date and one terminal audit agree after normal completion, cancellation before a late commit and a lost completion reply. A corrupt inventory and an indeterminate send keep capture closed. The backup is a local R2 object. The bookmark is a controlled adapter. |
| T063e · Scheduled reconciliation | A duplicate event created a second backup. A queued job ran after cancellation. Six cases on each schema showed that losing a reply cleared the active count or that an unrelated result could satisfy reconciliation. | The tests interrupt both schedules after local maintenance, backup, history or health writes. After eviction the same release verifies the run-specific records, backup manifest and checksum. A repeated decision leaves the same objects and count. A delayed reply cannot start history or health after cancellation. Missing proof returns 503 and keeps the run active. |
| T063g · Partial resume checks | Four cases resumed both admissions with a mismatched or missing runtime version or flag. | After restart the private control compares the deployed Worker metadata and effective flag with the intended or recovered pair. Wrong values return 409, missing values return 503 and neither cron writes. The off release requires a matching off Worker. The end-to-end opening and recovery probes remain open. |
| T063h · Partial activation checks | Ordinary promotion could request on from a verified off pair. A delivery digest or sender change, missing cohort or unrelated mailbox results did not block qualification. | The local ownership check refuses an ordinary off-to-on transition and restricts activation to the verified off pair. The package and deployed checks compare verification delivery and sender for on. A web change requires a new matching inquiry record while the unchanged verification cohort still qualifies. The protected activation operation, browser suspension and recovery remain open. |

The focused release, configuration and mail-trial suites passed 71 cases. The scheduled dispatch and recovery rehearsal suites passed 66. The companion command `pnpm exec vitest run --config scripts/cloudflare-recovery-rehearsal/legacy-write.config.ts` passed all 26 selected cases and is included in the quality workflow. It stages the pinned 001 client editor with the release request ID and audit changes, the shared admission wrapper and migrations 0001–0003. It exercises the control code on the old schema. A packaged rollback Worker still needs qualification. The tests call the named entry point in the Workers runtime. No production service binding was created.

T065e still needs finer-grained receipts for an interruption inside cleanup, media or deletion-ledger operations. The current implementation keeps uncertain effects outstanding. The tested recovery cases use completed local provider writes with a lost reply. The [Settings regression results](./plan.md#contract-verification-2026-11-22) are separate from activation approval.

#### T069 · Checks after the release changes

The first full run exceeded the configuration test deadline. The test now calls the same preparation function in-process and keeps the Wrangler dry runs. A later parallel run on a 24-thread host exceeded two five-second document test limits and the following HEAD case failed its dispatch assertion. All 604 tooling, shared and web tests passed with four workers. The full four-worker suite then passed 1,099 tests, with the opt-in diagnostic verified separately. Vitest now caps concurrent workers at four on larger hosts. The deadlines and assertions are unchanged.

All 24 Chromium desktop and mobile smoke checks and the isolated two-stack test passed. The diagnostic ran the intentional failure, inspected the failed step in the local trace viewer and verified the masked image and artifact scan. The production dependency audit was clean. The development audit reported one low-severity finding. The repository privacy scan blocked zero of 694 files. The browser artifact scan blocked zero of six report files from the Settings, isolation and smoke runs.

Visual inspection of the desktop Chromium A4 print output and the download covered all three pages of each. Maternity, Newborn and Family each showed the same studio session, $250.00, two inclusions and revision `01K00000000000000000000001`. The headings, lists, rules and footers were legible without clipping or overlap. The desktop and mobile downloads had identical text on all three pages. This was a synthetic fixture. Business approval and the complete release matrix remain outstanding.

The final `pnpm check` passed formatting, lint, type checking, 1,099 tests and the production builds. The only skipped case was the separately verified diagnostic. Running the read-only promotion preflight against the working task lists stopped in both modes at 001 T001, the first of ten unchecked 001 tasks. This check ran before reading deployment credentials or making any provider changes.

The protected workflow currently prepares both packages and runs Wrangler locally with read-only inputs. T065 and T076 remain open. Before a live change the runner still needs deployed routing and alias checks, the two-host block, actual owner and operator bindings, independent provider checks, native capture, migration, deployment, opening and recovery integration. Only client date and details edits through the ordinary client PUT have the D1 cancellation protocol. Other interrupted operations without verified outcomes stay outstanding. The original exposure inventory remains open.

#### T063g/h/j · Private opening checks, December 15

With `pnpm exec vitest run scripts/tests/release-gate.test.ts -t "fresh private probe"`, both V1 modes initially opened after resume with a private-candidate result. The expected behavior is refusal before the edge callback until the release has fresh, successful production evidence for the resumed deployment and closure.

The same two cases passed after binding the probe to the release, target, pause, resume time, versions, digests and mode. Adding `apps/api/tests/scheduled-dispatch.test.ts` and using `-t "fresh private probe|uses normal owner"` passed four tests. The local Worker refused a paused or signed-out probe. The authenticated probe advanced the stored session activity. Off returned the owner 409 and four neutral 404s. On created a synthetic link, read only the verification prompt and revoked it with a subsequent 404. Neither issued codes or sent mail. No public host was changed.

#### T063g · Final delivery comparison

After the private probe passed, `pnpm exec vitest run scripts/tests/release-gate.test.ts apps/api/tests/config.test.ts -t "late Settings|V1 opening drains"` reproduced opening on the obsolete inquiry match. The two private controls returned 404 and a second Settings write succeeded while the first was in flight. `pnpm exec playwright test e2e/settings.spec.ts --project=chromium-desktop -g "Settings hold" --workers=1 --retries=0` received 200 where the owner needed a retryable 503. The expected result is a closed edge until the previously admitted write settles and the serving profiles match receipt evidence under a durable hold.

The prior two cases, the two private probe controls, and both modes of `final .*delivery read` now pass. The Worker returned 202 during the admitted save, 200 once drained and 503 to a second writer. Wrong credentials, status-only callers, a stale attempt and an early release were refused. Eviction preserved the hold. An unrelated client edit could still start. The runner refused the original T071 profile after the recipient change and a different T073 digest while enabled. It kept the hold and both applicable trial IDs across a lost edge response. The local edge adapter was called once. All six Settings API cases passed. All six desktop and mobile Chromium runs of `e2e/settings.spec.ts` passed, including the 503, retained draft and one explicit retry. The controls ran locally with synthetic profiles.

#### T063i · Interrupted signing-key retirement

`pnpm exec vitest run apps/api/tests/scheduled-dispatch.test.ts -t "signing rotation"` resumed with 200 after eviction while retirement was pending. The private operation returned 404 and D1 retained two active links, two codes and two grants. `pnpm exec vitest run scripts/tests/release-gate.test.ts -t "known signing"` allowed rollback with no signing generation. The expected behavior is a closed release until retirement is verified and the actual runtime is bound to the approved generation.

The same Worker test passed after the release was bound to the outgoing and approved generations. Eviction and a repeated retirement left two retirement markers, no active outgoing links, codes or grants and unchanged post-retirement revisions. A rollback with the retired key returned 409 on resume. An unreadable key returned 503. Only the approved key resumed the recovered API. The untouched link, unused code and remembered grant each returned 404. A fresh share showed only the verification prompt and returned 404 after revocation, with no additional sends. All 28 `scripts/tests/release-gate.test.ts` cases passed, including lost replies, rejection of a previously retired generation, prior digest checks and both controls on the rebound deployment. This completes T063i locally. Integration into the protected deployment workflow and the separate T076i rehearsal remain open.

`pnpm exec playwright test e2e/client-session.spec.ts --project=chromium-desktop --project=chromium-mobile --workers=1 --retries=0 -g "suspension and reactivation|two-generation"` passed six checks. Two remembered contexts, one Forget during suspension, a separate mail-free probe and the untouched original grant survived the local mode cycle as required. The pending code succeeded once at 15 minutes minus one millisecond, failed on replay and was refused at equality in an independent run. The untouched grant required verification at its original 30-day deadline. The counter remained at three synthetic messages. These mode changes used the isolated application harness. They do not establish a hosted activation.

#### T063g · Last inquiry before migration

Both `pnpm exec vitest run apps/api/tests/recovery-rehearsal.test.ts -t "last inquiry claim"` and `pnpm exec vitest run --config scripts/cloudflare-recovery-rehearsal/legacy-write.config.ts -t "last inquiry claim"` failed three cases. An admitted inquiry completed during drain, the release retained no expiry and resume returned 200 one millisecond early after restart. An empty inventory was indistinguishable from an unchecked one. An unreadable table incorrectly allowed capture.

The three cases now pass on V1 and on the archived 001 handler with migrations 0001–0003. The latter applied 0004 before resume. The verified maximum remained outside D1 after the rows were cleared and the coordinator restarted. The last millisecond refused resume and new mail admission. Equality permitted both. The empty case reopened immediately. A failed read kept capture idle. All 29 selected cases in the separate 001 configuration passed.

#### T063g · Recovery after private and public writes

`pnpm exec vitest run apps/api/tests/recovery-rehearsal.test.ts -t "acknowledged date"` reproduced selection of a rollback without specifying its source or data compatibility after an acknowledged date edit. In both cases the older local R2 point still contained January 1 and the fresh capture contained February 3. The first run lost the resume reply under the block. The other lost the edge reply before the acknowledged write and simulated a failed external check. Selecting the older point would overwrite the edit.

Both date-edit cases passed after enforcing the new closure ID and the recovery strategy. A post-resume backup or bookmark restore is refused. A compatible code rollback and a repair on the current schema each preserved the acknowledged date with one success audit and zero provider attempts. The tests used real local D1, R2, owner handlers and release coordinator, with controlled edge, deployment and bookmark adapters. Missing, stale and unreadable resume markers kept both admissions paused. The five local release, recovery, scheduling and Settings suites passed 118 cases. This closes the local T063g tests, independently of protected deployment or T076g.

#### T063h/j · Protected activation and enabled updates

`pnpm exec vitest run scripts/tests/release-gate.test.ts scripts/tests/release-config.test.ts -t "protected activation|prepared configs"` showed that package preflight ignored an absent, competing or off starting deployment for an on promotion. It rejected a valid activation as an unknown operation. The release owner also accepted a web deployment during a flag-only activation. The expected outcome is a separate, verified off-to-on API change or a verified on-to-on update, with the original version available for recovery.

Four more enabled preflight controls in the same test accepted a missing private on probe, a send, a reused off API version and an unrelated web version.

The protected workflow now offers a separate activation preparation and excludes the web job in that mode. Its release package check matches the deployed starting pair to the verified production record. Missing tasks, T073, a competing owner, an unavailable rollback or a missing or mismatched on rehearsal all block the check. A new release cannot turn on sharing with an ordinary promotion.

The two tooling suites passed 43 cases, including five synthetic transitions with `pnpm exec vitest run scripts/tests/release-config.test.ts -t "production transition"`. A successful activation kept the same web version. An unsuccessful activation recovered the verified off version and waited for the saved recipient’s T071. The on update cases covered normal opening, a failed probe and a changed sender. Both recovery cases refused T073 for the candidate delivery digest when reopening the previous API. After matching both receipts the recovered pair opened once with zero probe sends. These tests use isolated release records, archived module fixtures and controlled edge responses. The production jobs remain read-only dry runs.

### T063k · isolated 001 pair (2026-12-15)

- Red before changing the browser fixture. `pnpm exec playwright test e2e/site-content.spec.ts --project=chromium-desktop --workers=1 --retries=0 -g "001 pair uses"` built 001 web at `bfed491b7ad99422e07d10e144a664737dfddd3a` but /public/v1/bootstrap returned 200 instead of 404. The existing helper kept V1 on the API port. The regression also requires a count of synthetic provider attempts distinct from delivered messages and an upgrade to V1 in place.
- Green for the isolated pair. The same Chromium case saw 404 on the V1-only path and a healthy legacy response, then 200 after applying the current migrations on that storage.
- Red on the original 001 web and API pair at the pinned commit. `pnpm exec playwright test e2e/inquiry.spec.ts --project=chromium-desktop --workers=1 --retries=0 -g "001 pending inquiry"` failed in all three cases. After the synthetic sender returned 202, retryable 502 or uncertain 504, the gateway held the response and the browser's next refresh failed. No “Load the form again” action appeared in any case.
- Red for gallery isolation and expiry on the same original pair. `pnpm exec playwright test e2e/site-content.spec.ts --project=chromium-desktop --workers=1 --retries=0 -g "001 archived feed"` opened an empty Home, published a first synthetic family portrait and acquired it on focus. The archived feed returned one portrait instead of zero. After withdrawal the server returned an empty gallery, but each tab on Home, Family, Newborn and Maternity still displayed a portrait with refresh held through 60,001 ms and page return. All reads used /public/bootstrap. A subsequent healthy refresh removed the portraits.

### T063h · browser release control

`pnpm exec playwright test e2e/client-session.spec.ts --project=chromium-desktop --workers=1 --retries=0 -g "suspension and reactivation.*before expiry"` returned 200 rather than 409 for an activation requested on the already enabled browser fixture. A direct flag override could not demonstrate release ownership, fresh admission or the actual post-resume probe.

Both pending-code variants passed on Chromium desktop and mobile. The test-only adapter now invokes the release owner and the running Worker coordinator through pause, capture hold, resume, probe, Settings hold and final confirmation. Deployments, edge and delivery identifiers remain synthetic. A repeated on activation returned 409. Both off and on proofs observed normal owner activity, no new code rows and no provider attempts. On the unchanged link only the forgotten browser needed immediate verification. The other grant kept its original deadline. The pending code worked once one millisecond before its deadline and failed at the deadline on a fresh run. The same isolated run exercises off promotion and activation without a database reset. The separate late-recipient, rollback and Settings checks above cover the failed activation path.

### T063k · predecessor browser results

`pnpm exec playwright test e2e/site-content.spec.ts e2e/inquiry.spec.ts --project=chromium-desktop --workers=1 --retries=0 -g "001 (pair uses|archived feed|open editors|pending inquiry)|previous built Contact"` passed all seven cases. The unmodified tab acquired a portrait from an empty start on 001, then received zero portraits after switching to the migrated API while the bounded reader still received the approved portrait. The staged 001 pair served an empty archived gallery and read only /public/001/bootstrap on its public pages. All four views cleared withdrawn photos during a stalled response, on background return and after the delayed reply.

All three 001 inquiry responses stayed visible through recovery. The original fields and validated studio email survived. Each case had one POST and provider attempt through recovery, with a second explicit submission only for the retryable refusal. An additional outage preserved the receipt hold. The archived editors needed no changes. After migration the old FAQ, page and pricing saves returned 428, showed recovery instructions and preserved the three drafts without changing the new publication. The old notes edit returned 400 with new-tab guidance. Reapplying only those notes on a fresh record preserved the current address, date and active share. This qualifies local browser behavior only. T065k packaging and T076k deployed rehearsals remain open.

### T065h · private verification summary

Red before adding installation to the opening operation. `pnpm exec vitest run scripts/tests/release-config.test.ts -t "final on delivery read"` reached the simulated edge change despite a mismatched recovery bucket. The expected result was refusal before changing traffic. The case also checks unreadable installation, a retry, the exact summary and path, and zero writes when sharing is off.

The installation and final comparison cases passed for both modes, including a wrong bucket and a missing read-back. A further integration red with `pnpm exec vitest run apps/api/tests/config.test.ts -t "private release summary"` showed why the existing conditional trial store cannot serve as the installer. Its own read returned the original value, but the Settings reader returned false for the same profile because the object contained the trial ownership envelope.

Green on the local Worker with D1 and R2. The release verification adapter writes the aggregate directly, uses conditional writes and rejects unrelated keys. Settings accepted the intended profile and refused another. A stale write could not replace the newer object. The two release suites and Settings passed 50 tests in total. The protected production workflow has no write adapter connected yet.

### Local verification · December 15, 2026

- `pnpm exec playwright test --project=chromium-desktop --project=chromium-mobile --workers=1 --retries=0 -g "suspension and reactivation|v1 pending inquiry|@smoke"` passed 34 cases. The outage check inspects the disabled submit element even where V1 hides it. The two-browser test uses a second, independent synthetic record for the private probe.
- `pnpm exec vitest run --config scripts/cloudflare-recovery-rehearsal/legacy-write.config.ts` passed 30 selected cases on the pinned legacy application with the current release controls. The first integration run could not load the V1 signing helper from 001. The harness now resolves the release-only signing and admission dependencies from the current checkout.
- `pnpm e2e:isolation` passed. The separate `RI_VERIFY_DIAGNOSTIC=1` run of `scripts/tests/diagnostic-trial.test.ts` passed the intentional failure, local timeline, masked screenshot and privacy checks.
- `pnpm security:dependencies` passed the configured threshold. The production audit was clean. The development dependency tree still reports the existing low-severity minimatch advisory GHSA-3924-r96c-gp9w.
- The two controlled-time session journeys, Settings sender change and held-save retry also passed all 12 cases on desktop Firefox and desktop and mobile WebKit. The checks used Playwright projects with no diagnostic retries.
- All 20 accessibility and security cases passed across the five Playwright projects. This covers automated checks and browser keyboard journeys. Physical-device and screen-reader review remain outstanding.
- The first full run hit the five-second migration test timeout. An isolated rerun passed all four migration tests. The final `pnpm check` passed formatting, lint, type checking, 1,124 tests and the production builds. The one opt-in diagnostic was exercised separately. `pnpm security:secrets` and `pnpm security:artifacts` blocked zero files.

T063 is complete for local test coverage. T065 and T076 remain open. The protected workflow still performs read-only preparation and dry runs. Live deployment, edge routing, production control bindings, native recovery capture and rollback packaging require integration and protected rehearsal. Incomplete write and scheduled effects without durable outcomes still block reopening. No production deployment, real mailbox send, reviewer communication or approval took place in this run.

### T065f · Description check before admission, December 15

The expected result of `pnpm exec vitest run scripts/tests/release-config.test.ts -t "production transition"` was refusal before recording write admission on a Home and Family collision. All five scenarios originally resumed. All five passed after the release owner required a fresh description read for the serving pair. Initial promotion, activation and recovered V1 code use the same check. It rejects a missing reader, incomplete defaults, different archive, stale closure or duplicate wording before changing the owner record. The earlier SQLite case covers the acknowledged edit, correction and fresh closure. All 84 tests across release configuration, release gates and API recovery passed before the additional negative checks. Hosted rehearsal remains separate at T076f.

### T065b · Deployed routing inventory, December 15

Authenticated Cloudflare reads found zero zone Worker routes. Both `app.radiantimagesct.com` and `api.radiantimagesct.com` mapped to `ri-t071-tester`. The apex still mapped to `radiant-images-branding`. The production web Worker was absent and the API had both workers.dev and preview URLs disabled. These tester mappings cannot establish production service or resolve historical exposure.

With `pnpm exec vitest run scripts/tests/release-config.test.ts scripts/tests/release-gate.test.ts -t "final .*delivery read|deployed host inventory"`, both modes originally reached the simulated edge change despite a tester mapping and the protected jobs omitted the inventory read. The three cases passed after adding the checks. The release configuration, gate and routing suites passed 47 cases together. The read-only `scripts/release-ingress.ts verify` command refused the actual web mapping before any change. Rule writes, restart and external denials used a controlled provider. No live rule, route or Worker was changed.

### T065c–e · Private capture and interruption checks, December 15

`pnpm exec vitest run apps/api/tests/scheduled-dispatch.test.ts -t "private pause capture|replacement runner reconciles"` covers the new controls. The original copy request returned 404 before the hold. The first implementation refused a replacement runner with a held pause, allowed finish before copy and allowed a protected 0003 resume with a marker alone. A separate restart case found the runner could read a queued job and interrupted edit but could not resolve them.

The updated controls keep the pause through coordinator eviction, reuse one immutable copy, reject a changed bookmark and require a verified point before finish or protected resume. The replacement runner validates the entire operator inventory, obtains the two durable cancellation results and reads the drain again. A normal capture does not cancel a live writer. Mismatched IDs, duplicate entries, missing counts, status-only credentials, injected restore keys and restoration after write admission all fail closed. Both rollback paths preserved the approved image bytes in three sizes and denied the withdrawn image in each size.

The prepared-config test first found no runner configuration. It now checks the named service on both API builds, rejects a different target, refuses cross-release requests and verifies proxy disposal after interruption. A local Wrangler proxy loaded the generated binding with remote access disabled. The staged 001 suite passed 34 cases. Five local release and recovery suites passed 127 cases. The provider bookmark responses and database rewind were modeled. Real D1 and R2 bindings here were local. Protected deployment, live handoff and recovery, and finer-grained reconciliation for interrupted provider effects still need verification.

### T065k · Bounded rollback package, December 15

The prepared-config check initially routed marketing pages to the predecessor's private fallback Worker. The 001 pause case reached authentication and returned 401 instead of 503. The old-schema test setup subsequently returned 404 on the bounded feed. The staged API now uses the current admission and recovery code with the original 001 handlers and validators, and the source test uses the same feed changes as packaging. The CI test first found no bundled recovery check. The quality job now builds a fixture ZIP and verifies its digest before loading the bundled API, private entry point and coordinator with migrations 0001–0003.

The archived restore module from `e8d1feb685a4` retained SHA-256 `8bd86115d9b7e4d57087afb4294deb9d0d8f0e0a66289cf07a256eee7ed7a6d6`. Packaging changed, so the permission checks were repeated on the bundled API. The local package starts from `bfed491b7ad99422e07d10e144a664737dfddd3a` and uses the public fixture settings in the quality workflow. It is ineligible for deployment. Production qualification and T076 require the actual protected package and release tooling revision.

| Local input | SHA-256 |
| --- | --- |
| ZIP | `0bd4d26ff22b8b7fc9db9753a5db6b257a0f0feb50d7d7f61cdbca4737a1d50a` |
| API module manifest | `4b8f8782fdb21d330c5c0f8dcc59294c7e8ab7045b51074df7ebba56ab79570b` |
| Web module manifest | `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` |
| Static assets | `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` |

The first Chromium run exposed an ambiguous status assertion during a second failed refresh. Waiting for the reload notice to clear before checking the confirmed receipt made all twelve focused browser cases pass, including the three delayed outcomes on both versions and both sharing expiry cases. The bundle scan then found archived feed reads in Banners and Content. `pnpm exec playwright test e2e/site-content.spec.ts --project=chromium-desktop --workers=1 --retries=0 -g "001 open editors.*bounded"` confirmed the wrong request. After correcting those two staged routes, zero of the sixty static assets referenced the archived path and eleven referenced the bounded feed.

The final staged Chromium run passed all six cases selected by `001 (open editors|archived feed|pending inquiry)` with one worker and no retries. Both the original and bounded editors retained the four drafts, displayed the 428 guidance and showed the exact `client_form_updated` message returned with HTTP 400. The three delayed Contact outcomes and the portrait expiry case passed. The browser harness builds with local providers. The packaged API suite verifies the exact ZIP above.

During simultaneous full-suite, browser and package checks, two packaged tests exceeded five seconds and a following seed hit a duplicate gallery position. One client-session snapshot test in the full suite also exceeded five seconds. Serial execution with unchanged deadlines passed all 28 selected checks on the same ZIP in 8.48 seconds and all 23 client-session cases in 9.39 seconds. These local checks leave the protected handoff, production credentials, actual host bindings and deployed rehearsal open.

### T069 · Local checks after the capture and packaging changes, December 15

`pnpm check` passed when run on its own. Formatting, lint, type checks and production builds passed. Vitest reported 1,133 passes across 95 files. The one opt-in diagnostic test skipped by default passed separately with `RI_VERIFY_DIAGNOSTIC=1`. The standalone two-stack isolation case passed. `pnpm security:dependencies` passed the configured moderate threshold. The initial secret scan flagged static test credentials in three files. After switching those fixtures to random values, the final scans blocked zero of 706 source files and zero of two diagnostic files. The full hosted cross-browser matrix, print inspection and protected release evidence remain open.

### T065d and T065e · December 15 recovery checks

The local test baseline was `84888d5` with these changes, Node 24.14.0, pnpm 12.18.0 and Wrangler 4.162.0. Each selection below used `pnpm exec vitest run apps/api/tests/scheduled-dispatch.test.ts -t "<selection>"` on isolated D1, R2 and coordinator storage.

| Requirement and selection | Observed before the change | Observed after the change |
| --- | --- | --- |
| QR-005e/g · `interrupted Settings transaction` | Both a committed save and an abandoned save returned 503 during reconciliation. | Both passed. Each outcome survived eviction. The later transaction lost, one audit remained and capture could finish. |
| QR-005e · `private pause capture` | After both captures finished, a replacement runner refused the drained closure on both rollback paths. | Both passed. It revalidated the same stored copy and returned the sealed bookmark with no further bookmark calls. A different pending operation was refused. |
| QR-005g · `scheduled reconciliation after an interrupted` | All four lost replies returned 503 despite a committed effect. | All passed after D1 cleanup, ledger initialization, orphan removal and daily backup. A corrupt daily copy kept the run active. After verification the separate cutover copy succeeded. |
| QR-005g · `fences later effects` | A committed cleanup with its reply still in flight could not be cancelled. The worker reached health after the reply arrived. | Cancellation drained the run. Returning the original reply started no later writes. |
| QR-005g · `confuse the receipts` | Six writes had only five distinct IDs across D1 and R2. | All six IDs were distinct after the step name was included. |

The four focused API suites (scheduled dispatch, operations, config and recovery rehearsal) passed 123 cases. `pnpm exec vitest run --config scripts/cloudflare-recovery-rehearsal/legacy-write.config.ts` passed 42 selected cases. The subsequent sealed-capture extension passed both cases and the replacement-runner control. The offline package commands in the quickstart passed 36 cases with `packaged-001.config.ts`, including both rollback permission checks. The fixture ZIP SHA-256 was `ca12763c7731913de7d1bb99e2a96ac50e3846c28fb0e8e0656f74c94be2c938` and the API manifest was `0383f059d12252da3091ac0fc735c258c589ae27b1a8072d9f0c5c9aa128b801`. Web modules and assets matched the earlier T065k fixture. D1 bookmarks and rewinds used the controlled provider. Unresolved external effects keep capture closed. Hosted evidence remains under T076.

At 22:31 UTC a read-only Cloudflare inventory using the existing Wrangler login found no zone Worker routes. The app and API domains both pointed to `ri-t071-tester`. The Worker list included `radiant-images-api` and `radiant-images-web-rehearsal` but lacked `radiant-images-web`. The apex still pointed to `radiant-images-branding`. The production mapping check remains blocked.

### T065a, T065g and T065i · December 15 release controls

The following checks used local isolated deployments and synthetic observations. Each selection ran with `pnpm exec vitest run` followed by the arguments shown.

| Selection | Observed before the change | Observed after the change |
| --- | --- | --- |
| `scripts/tests/release-config.test.ts -t "T074 requires"` | Both tests failed. Twenty-eight altered observations passed despite missing or mismatched evidence. | Both passed. The release gate checks origins, migration, version pair, final off time, private outcomes and the ordering of the separate enabled check. |
| `scripts/tests/release-gate.test.ts scripts/tests/release-config.test.ts -t "suspension\|prepared configs"` | Three cases failed. Preparation could skip reading the starting pair or prepare a web upload, and the durable claim allowed a substituted release. | Both jobs check the starting pair. Suspension preserves code, assets, web version and signing generation. All 52 cases across the three release suites passed. |
| `apps/api/tests/scheduled-dispatch.test.ts -t "a signing rotation"` | Retirement on the wrong outgoing version or generation returned 200. The private probe ignored retired inputs. Seven assertions failed. | Retirement refused both mismatches. The expanded five-case selection with `scripts/tests/release-gate.test.ts` passed for rotation, signing controls, ordinary suspension and the normal owner probe. Only the neutral results are retained. |

The protected workflow continues to run read-only checks. The private operator connection and production deployment remain unqualified. No hosted release, rotation, real mailbox delivery or traffic change took place during these checks.

### T065g · December 15 internal resume rehearsal

`pnpm exec vitest run apps/api/tests/recovery-rehearsal.test.ts -t "an acknowledged date survives"` first failed both the private and public failure cases. A wrong mode was refused by the coordinator but left a pending resume intent in the durable release record. Both cases then passed using `resumeDeployment`. A wrong or unreadable mode, version mismatch, changed archive or generation, different release ID or open host left the admissions closed with no intent. After a lost reply and coordinator eviction the replacement runner rejected an unrelated pair and incomplete status. It confirmed the reopened admissions with one total resume POST. The later acknowledged date survived each recovery path with a single audit record and no email. The rollback checks required the actual recovered versions. These results used local Workers with synthetic provider observations.

### T065, T069 and T078 · December 15 local regression run

- `pnpm check` passed formatting, lint, types, 1,145 tests across 95 files and the production builds. The opt-in case passed separately with `RI_VERIFY_DIAGNOSTIC=1 pnpm exec vitest run scripts/tests/diagnostic-trial.test.ts`. That check includes the expected failing inner retry, readable trace, screenshot mask and privacy scan. The first full run was interrupted before a result, so these counts come from the complete rerun.
- The normal held-save case hit the five-second runner deadline in a combined selection, passed in isolation and hit the same deadline on the staged 001 build (6.81 s). This combined rehearsal covers two owner edits, eviction, verified backup and resume. It now has a 20-second test timeout. The barrier polling deadline, application limits and assertions did not change. `pnpm exec vitest run --config scripts/cloudflare-recovery-rehearsal/legacy-write.config.ts` passed all 42 selected tests. The three held-save cases took 730, 296 and 357 ms in that run.
- Rebuilt the bounded 001 fixture with the public test settings from CI. `pnpm exec vitest run --config scripts/cloudflare-recovery-rehearsal/packaged-001.config.ts` passed all 36 selected checks. SHA-256 values were `48b72ddbb3a3bd709b5795ea0680346500d4ba22bd128d89933c7950830adf6a` for the ZIP, `6e5de0142c2a8232834604e7526a3cafd5e444b14bfa9301ab331e319961d896` for the API modules, `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` for the web modules and `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` for assets. These digests identify only the offline fixture.
- `pnpm exec playwright test e2e/client-session.spec.ts e2e/settings.spec.ts --project=chromium-desktop --workers=1 --retries=0 -g "suspension and reactivation|two-generation|Settings hold|sender|settings update"` first returned 500 for both suspensions. The local fixture still attempted a web deployment. It now changes the API alone, reads the effective flag and uses the verified resume path. All six cases passed on rerun, including the original two browser grants and pending code before and at expiry. After this fixture update, format, lint, type checks, five focused recovery cases and eight browser adapter tests passed. The standalone worker isolation test passed.
- `pnpm security:dependencies` reported no production advisories and one low-severity development advisory. Hosting, real mail, studio approvals and manual browser checks remain separate release gates.

### T067 and T069 · December 15 browser checks

On Windows 10.0.26300, Playwright reported Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2. All runs used isolated synthetic data, one worker and zero retries.

| Command | Observed result |
| --- | --- |
| `pnpm exec playwright test e2e/accessibility.spec.ts e2e/security.spec.ts --workers=1 --retries=0` | All 20 cases passed across desktop and mobile Chromium, desktop Firefox, and desktop and mobile WebKit. |
| `pnpm exec playwright test --project=chromium-desktop --project=chromium-mobile -g "@smoke\|suspension and reactivation" --workers=1 --retries=0` | All 24 smoke cases and four suspension cases passed, including sender evidence, both pending-code deadlines, the owner workflow and automated pricing revision checks. |
| `pnpm security:secrets` and `pnpm security:artifacts` | Zero blocked across 707 repository files and 16 browser diagnostic files, including the failed suspension run. |

The local T065d and T065e controls exercise the T065c private pause and admission implementation. Emulated devices do not establish physical device or screen-reader coverage. The full hosted matrix, manual print and PDF inspection, and hosted performance and recovery trials remain open.

### T065c · Protected first installation, December 15

The [protected workflow](../../.github/workflows/release.yml) defaults to verification. The explicit [first installation](../../scripts/release-installation.ts) applies only to the original 001 API with sharing off. It stages both inactive versions, installs the API under closure, restores the schedules under the same pause and verifies capture. It leaves the original web version in place, both public hosts blocked and both admissions paused. The later V1 migration has a separate guard.

| Local check | Failure observed first | Result after correction |
| --- | --- | --- |
| `scheduled-dispatch.test.ts` with `-t "verified R2 handoff"` | The private handoff returned 404. Early capture returned 200 before the permanent marker. A missing backup could still advance the release to capture. | The service verifies the staged version, blocked admissions, terminal legacy record and matching coordinator owner. A damaged marker or a missing backup prevents confirmation. The runner can recover after loss of the transfer reply. |
| `release-gate.test.ts` with `-t "protected installation fences\|installation provider rejects\|protected predecessor qualification"` | Preparation ended before closure. The workflow lacked the protected ZIP check and did not reject an incompatible installation request. The initial claim omitted the cron inventory. | The runner records its claim before upload, checks both deployed versions and the 0003 journal, refuses split traffic and ambiguous upload tags, and requires terminal evidence through trigger closure. Lost block and deployment replies produced one API deployment. |
| `release-gate.test.ts` with `-t "first migration needs"` | The first V1 deployment ran before migration. | The runner checks the same pause, both closed hosts, the serving version pair, sealed R2 copy and current D1 bookmark. It reconciles a lost migration reply by reading the new schema. Both affected recovery cases passed after the rehearsal followed that transition. |
| `scheduled-dispatch.test.ts` with `-t "installation runner recovers"` | This integration case combines the upload and ownership interruptions above. | Two coordinator restarts preserved the same pause. One backup and two bookmark reads sufficed across retries. The local checks use isolated D1, R2 and Durable Objects with controlled provider responses. |

The first 001 regression run refused three later inquiry closures with HTTP 409. Restricting the extra reservation check to the staged API restored those controls. The old-schema configuration passed all 44 selected tests. The packaged configuration passed all 38 selected tests against the following freshly built CI fixture. The Wrangler dry runs also compared both Worker module sets byte for byte for deployment and inactive upload.

| Offline 001 fixture | SHA-256 |
| --- | --- |
| ZIP | `763345c99949c9ce781b95e4054d866e0a37d74ee9e14439123de02e5b63caa7` |
| API module manifest | `39ca582ea1fbd9831cfab4cdbd8e9f9a11902d16417003e5d14cb1168ca6a6be` |
| Web module manifest | `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` |
| Static assets | `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` |

This fixture cannot authorize deployment. T076c still needs an isolated hosted rehearsal with the approved package, actual routing and permissions, and provider observations. T065a, T065b and T065k still need the protected path through web deployment, verified opening and recovery. No production release, traffic change, live mail or public opening was attempted.

### T065b and T069 · Verification after the installation changes, December 15

Authenticated read-only checks at 23:35–23:36 UTC found both application hosts on `ri-t071-tester`, the apex on `radiant-images-branding`, no zone Worker routes and no production web Worker. The production API had one version serving 100%, migration tag `bulk-reads-v1`, both configured crons and both public aliases disabled. The read-only `scripts/release-ingress.ts verify` check stopped at the unexpected web mapping. Keep installation blocked.

| Check | Result |
| --- | --- |
| `RI_GET_PROFILE=release pnpm check` | Format, lint, type checks and production builds passed. 1,151 tests passed in 95 files. The opt-in diagnostic ran separately. |
| `RI_VERIFY_DIAGNOSTIC=1 pnpm exec vitest run scripts/tests/diagnostic-trial.test.ts` | Passed with the expected inner failure, readable retry trace, masked screenshot and clean artifact scan. |
| `pnpm e2e:isolation` | Passed with one worker and no retries. Two diagnostic files passed the privacy check. |
| Chromium desktop with `-g "001 (open editors\|archived feed\|pending inquiry)"` | All six passed without retries. The accepted, rejected and lost replies preserved the inquiry state. Both editors retained drafts and only bounded readers received portraits. Two diagnostic files passed the privacy check. |
| `pnpm security:dependencies` | Passed the configured threshold. One low-severity development advisory remains. |
| `pnpm exec playwright test --list` | Discovered 620 tests in 18 files. The complete release matrix and manual print and PDF checks remain open. |

### T068 · Mobile Portfolio loading after the release changes, December 15

The [local measurements](./evidence/t068-install-20261215.json) retain the full GET inventory, all 20 synthetic inquiry times and each set of 50 cold visits. These runs used the release profile on the local Worker stack, 200 synthetic clients and 60 fixture photographs. The browser had a 375 × 812 viewport, DPR 1, 4× CPU throttling, 1.6 Mbps down, 750 Kbps up and 150 ms round-trip latency.

With 10 warm-ups and 100 samples at concurrency five, all 24 GETs passed their contracts and timing limits. The highest p95 was 446.47 ms on `/admin/testimonials`. Independent session view, verification and forget p95s were 58.71, 87.20 and 55.95 ms. All 20 independent mobile inquiries reached visible synthetic acceptance within 1,417.91 ms.

The first Chromium run of `e2e/performance.spec.ts` passed five checks. Two Portfolio visits breached the 2,500 ms LCP budget at 2,504 and 2,508 ms. The focused `web-worker.test.ts` check found the image preload at offset 1,903, after the first module preload at 364. Moving it before the module requests and publication data passed the focused check. A repeat of the ten-route cold profile still recorded a 2,696 ms Portfolio paint.

A local trace identified the first portrait as the largest element. Four nearby lazy images competed with it. The server and interactive Portfolio tests first failed because the subsequent figures had no mobile preview source. The first portrait now retains its original responsive selection. On narrow screens with scripting enabled, later pictures can start with their existing thumbnails. Hydration removes that source and the browser selects its responsive image. The script-free path retains the responsive images.

The diagnostic visits fetched four additional previews whose fixture bodies total 56,176 bytes. Include those requests when measuring the cold gallery and cache traffic on the deployment. The HTML and module changes require fresh deployed web evidence. The previous hosted cohort used different bytes.

The final Chromium repeat passed the same 50-visit profile. Portfolio median usability was 2,230.80 ms and the slowest LCP was 1,936 ms. Verified session median usability was 2,309.14 ms. Family came closest to the three-second median limit at 2,978.59 ms. Two Family visits and two verified-session visits individually exceeded three seconds. Maximum JavaScript was 219,145 bytes and the largest above-fold image total was 65,404 bytes. Artifact checks blocked zero files across all three profile runs.

These results use local fixtures. Both device classes still have insufficient field data. The final renderer CPU cohort, actual service usage and headroom, approved photographs and hosted delivery checks remain open.

After the Portfolio changes, `pnpm check` passed formatting, lint, types, 1,152 tests in 95 files and the production builds. The opt-in diagnostic had passed separately. All seven Chromium desktop cases in `e2e/seo.spec.ts` passed without retries, including the eight marketing routes with scripts enabled and disabled. Both diagnostic files passed the privacy scan. The repository scan blocked zero of 712 files.

### Bounded 001 publication and package checks

December 16, 2026 UTC, local changes on `55f386f`. The [protected release](../../.github/workflows/release.yml) now separates verification, first installation through capture, and [publication](./quickstart.md#publishing-the-bounded-001-pair). Verification is the default. T065a, T065b and T065k remain open pending the actual approved package and deployed evidence. Both application hosts still mapped to `ri-t071-tester` in a read-only Cloudflare check. The apex mapped to `radiant-images-branding`. The zone had no Worker routes and the production web Worker was absent. No hosted deployment, purge, traffic change or live mail took place.

Each selection below used `pnpm exec vitest run` with the listed file and `-t` pattern. The application tests used isolated D1, R2 and Durable Objects. Provider version, edge, bookmark and interruption responses were controlled locally.

| Requirement and selection | Initial observation | Verified outcome |
| --- | --- | --- |
| T065a/b/k and T069, `scripts/tests/release-gate.test.ts`, `both protected jobs use\|protected predecessor qualification\|only the protected web` | The three workflow checks found no shared qualification action or separate web publication input. The later browser check found only the packaged API suite. | CI builds its fixture. Both protected jobs verify the supplied package, run the isolated recovery suite and check the exact archive in Chromium. The web child receives a publication credential only for an explicit publication request. |
| T065a/b, `apps/api/tests/scheduled-dispatch.test.ts`, `installation runner recovers` | The installed API returned 404 for the continuation after verified capture. The first implementation accepted final success with a new pause in force, returning 200. | Both starting states passed. A fresh pause prevents final success in the coordinator transaction. Stale ownership, changed reservation scope, changed starting version and mismatched completion tokens are refused. Lost handoff, web deployment and opening replies survive eviction. An unsafe private feed kept the hosts blocked. A changed public Home caused reclosure and pause. The same owner recovered and finished with one web deployment. |
| T065b, `scripts/tests/release-routing.test.ts`, `predecessor purge`, and `scripts/tests/release-gate.test.ts`, `installation provider rejects\|protected installation fences\|qualified publication uploads` | The provider adapters lacked the web deployment and two-feed purge. The first reservation did not carry the live starting web version. | The zone operation requires both denials and names only the two bootstrap prefixes. Upload recovery uses the reserved tag. The installation receipt rejects changes to the release, tooling, ZIP or binding digest. |

The [package check](../../.github/actions/qualify-predecessor/action.yml) used the offline CI settings and the pinned 001 source. The first browser harness bypassed static routing and returned 404 for Home. Routing the web requests through the local Worker test server fixed the fixture. The final browser run also verified the Home bytes via a private service binding. Both Home and Family displayed the synthetic image from the bounded feed, the archived gallery stayed empty and both tabs removed the image on refresh. No external website or mailbox was used.

| Offline artifact | SHA-256 |
| --- | --- |
| ZIP | `b3f58818edfad8e941ea4a2fb5b4f6c17ce0f94a1a9a9c07ac6d9df7bfdef873` |
| API modules | `ece6bace0dcba27eeb15f20047f8ad212abf259051e045ad050ba79894456421` |
| Web modules | `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` |
| Assets | `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` |

- `pnpm exec vitest run --config scripts/cloudflare-recovery-rehearsal/packaged-001.config.ts` passed all 39 selected cases. The corresponding `legacy-write.config.ts` selection passed 45. The `legacy-questionnaire.config.ts` check verified the pinned restore module and passed four cases.
- `pnpm exec playwright test --config playwright.predecessor.config.ts --retries=0` passed on the ZIP in bundled Chromium and again with `RI_SYSTEM_CHROME=1` in installed Chrome 158.0.8127.109. Each diagnostic scan blocked zero files. The eight desktop Chromium cases under the quickstart's 001 upgrade, editor, Contact and portrait selection passed with one worker and zero retries.
- T067 and T069, `pnpm exec playwright test e2e/accessibility.spec.ts e2e/security.spec.ts --workers=1 --retries=0` passed all 20 cases across the five configured projects. `pnpm e2e:isolation` and the opt-in diagnostic trial passed separately. `pnpm security:dependencies` passed the configured threshold with zero production advisories and one low-severity development finding.
- Actionlint 1.7.12 flagged the existing `ubuntu-26.04` label. [GitHub lists this runner](https://docs.github.com/en/actions/reference/runners/github-hosted-runners). Checking the workflows with only that specific label warning excluded produced no other findings. Hosted execution, physical-device coverage, screen-reader and print inspection, participant trials and the four T076 predecessor rehearsals remain outstanding.
- The final `RI_GET_PROFILE=release pnpm check` passed formatting, lint, type checks, 1,156 tests across 95 files and the production builds. The single opt-in diagnostic ran separately. Browser versions were Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2. The last repository and diagnostic privacy checks blocked zero of 717 and two files respectively. Both V1 modes and bounded publication rejected the actual open 001 T001. After the task notes changed, all 43 release gate and routing checks passed again.

### Protected rotation and rollback

December 16, 2026 UTC, local changes on `746cba1`. T065i passed on the synthetic release stack. T076i still requires a private hosted rotation. The [protected rotation runner](../../scripts/release-rotation-runner.ts) stops under closure. It does not resume admissions, unblock traffic, enable sharing or send mail. The full V1 promotion and opening sequence remains open under T065. No production action was attempted.

The table records the expected behavior, first failure and repeat result for each selection. Run `pnpm exec vitest run` with the listed files and `-t` patterns. The tests used isolated Workers, D1, R2 and Durable Objects with controlled external responses.

| Requirement and selection | First observation | Verified outcome |
| --- | --- | --- |
| T065h/j, `scripts/tests/{release-config,live-mail-trial,package-application}.test.ts`, `T073 cannot follow\|T073 refuses an unbound\|offline V1 ZIP` | The ZIP lacked a delivery digest. A trial with a different digest became active and three mismatched records qualified. | The full API module manifest identifies the delivery path. An unrelated digest fails before the trial hold or production qualification. The five-suite check including trial target and storage passed 79 cases. |
| T065i/j, `scripts/tests/{release-config,release-gate}.test.ts`, `prepared configs\|V1 on opening` | Preparation accepted missing or incompatible key material, reuse of the outgoing generation and a changed archive. Opening could use another API’s delivery digest. | Rotation requires the incoming generation and the three previous manifests. Enabled opening checks the serving API digest even on recovery. |
| T065h/i, `apps/api/tests/scheduled-dispatch.test.ts`, `private sharing probe leaves\|signing rotation\|probe uses normal` | Three failures left a synthetic link active after the attempted share. | All eight selected cases passed. The probe reconciles an uncertain PUT on its dedicated private fixture, revokes the link and still fails the check. A revision conflict cannot overwrite another edit. |
| T065i, `scripts/tests/release-gate.test.ts` and `apps/api/tests/scheduled-dispatch.test.ts`, `protected rotation\|explicit protected promotion\|installation provider rejects` | The private route returned 404, the workflow lacked the rotation choice and the provider rejected 0004. Initial recovery attempts could not reconcile lost deployment replies. A description conflict could allow retirement and a changed recovery delivery binding returned 200. | Both jobs check the request. Only the final child receives rotation credentials. The protected owner records unique upload tags, prior and approved generations and actual version IDs. Lost replies during staging, blocking, retirement, both deployments and both recovery changes reconcile after restart. A wrong binding, missing capture or conflicting descriptions keeps the run closed. |
| T065a/i, `scripts/tests/release-gate.test.ts`, `protected V1 verification\|explicit protected promotion` | The workflow omitted the offline V1 qualification step. The API child then dropped the selected rotation before archive verification. | Both children forward the selection and qualify the downloaded ZIPs before rotation. All 42 release-gate cases passed. |

The recovered code used the archived API digest and a distinct Worker version bound to the approved generation. In the T063i checks, retirement covered the untouched client. The old link, code and grant each failed neutrally, and a fresh share, open and revoke completed with zero new sends. The opening decision refused pending retirement, retired or missing generation evidence and missing probe results.

#### Offline package results

Both builds used the four public CI fixture settings in the [preparation procedure](./quickstart.md#protected-release-preparation). These hashes identify local fixtures only.

| SHA-256 | Bounded 001 | V1 |
| --- | --- | --- |
| ZIP | `855e52c330f0ec744e8194480bb513e36098c95b54932134bc46bb5c3906c93d` | `7e7d5f7576b1bf6ac1a7e0f87bd59e1693b7f77bbaba5d02e440e2fdd0a0af0d` |
| API modules | `a2a631fdd59d8f4999be2e7a8b3315542923c40aa334365aa5a22f9fc162bb75` | `0555e960011c74e3a24812def82aaa26b70d20996f12a987280980e7b2265684` |
| Web modules | `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` | `482d7f6e5cf72c09006d9d41fce758e5af71edb006eb534a503cd41799d2bce2` |
| Assets | `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` | `f52fab4ad922d21f9f68be1b82c876c3ef61b617c4161114734991139667db95` |

- The supplied V1 ZIP passed both sharing modes and the release gate selection, 43 checks in total. Its delivery digest equals the API manifest above.
- `packaged-001.config.ts`, `legacy-write.config.ts` and `legacy-questionnaire.config.ts` passed 39, 45 and four cases respectively. The packaged Chromium check passed with zero retries. Home, Family, Newborn and Maternity displayed decoded synthetic images. The browser used only the bounded feed. With earlier responses held and the portraits withdrawn, all four tabs cleared the portraits after 60,001 ms and stayed empty through recovery. The archived feed returned an empty gallery.
- T069 pricing inspection covered 15 rendered pages from five synthetic Chromium print and PDF files. The default three prices were $250. The revised Family name and $350.50 price fit without overlap in print and PDF. The other two prices stayed unchanged. The separate ID-free revision showed $264.50. The revision labels, currency, and page contents were readable without clipping. Physical print and studio sign-off remain outstanding.

#### Local release checks

- `RI_GET_PROFILE=release pnpm check` passed formatting, lint, type checks, 1,171 tests in 96 files and the production builds. The opt-in diagnostic ran separately. `RI_VERIFY_DIAGNOSTIC=1 pnpm exec vitest run scripts/tests/diagnostic-trial.test.ts` passed, including the expected failing inner retry, readable trace, masked screenshot and privacy scan. `pnpm e2e:isolation` passed as well.
- With `CI=true` and `RI_GET_PROFILE=release`, `pnpm exec playwright test --workers=5 --retries=0 --grep-invert 'performance\.spec\.ts'` passed 585 tests across Chromium desktop and mobile, Firefox desktop and WebKit desktop and mobile. The five controlled diagnostic entries were skipped by design. This included the sender evidence, owner workflows, 001 regression cases and accessibility checks at 320, 768 and 1280 px. The artifact scan blocked zero of 11 files. Performance ran separately with one worker.
- The dependency check found no production advisories and one low-severity development advisory. Actionlint 1.7.12 passed the three changed workflows with only the existing `ubuntu-26.04` label warning excluded. These were local runs. Hosted CI, physical devices, previous browser versions, assistive technology and participant testing remain separate.
- Against the checked-in task lists, bounded 001 publication, both V1 promotion modes and activation all refused 001 T001. No release flags, live-mail settings, domain bindings or studio records were changed.

#### T065i and T068 follow-up checks

`pnpm exec vitest run apps/api/tests/scheduled-dispatch.test.ts apps/web/tests/portfolio.test.tsx -t "protected rotation|prioritizes the first portrait"` initially failed four cases. An enabled API with a mismatched delivery digest returned 409 but replaced the previous verified owner record. All three service galleries also lacked the mobile preview source on later portraits. The release owner now validates the current delivery binding before claiming. Service pages reuse Portfolio’s preview for subsequent images on narrow screens with scripting available. The first portrait and the script-free path retain responsive images. All five selected cases then passed.

The [synthetic performance record](./evidence/t068-rotation-20261216.json) lists every GET, independent session operation, inquiry timing and cold visit. The initial `RI_GET_PROFILE=release` run of `pnpm exec playwright test e2e/performance.spec.ts --workers=1 --retries=0` passed five tests. The cold mobile test failed the service medians. The other 24 project entries were intentionally skipped because the profile runs once on desktop Chromium. The diagnostic scan retained all 18 files with zero blocked.

- With 10 warm-ups and 100 measurements per operation at concurrency five, all 24 GETs passed. The highest p95 was 107.55 ms on `/admin/banners`. Session view, verify and forget p95s were 67.30, 67.48 and 49.12 ms. All 20 synthetic inquiries reached visible acceptance in at most 931.37 ms. These measurements preceded the preview and claim corrections.
- Among 50 cold visits at 375 × 812 and 4× CPU slowdown, median usability was 3,049.79 ms on Maternity, 3,016.25 ms on Newborn and 3,038.10 ms on Family. The other seven routes passed. All 50 visits met paint, layout shift, JavaScript and visible image limits. The preview requests count toward future hosted traffic estimates. Production field data remains insufficient for mobile and desktop.
- With the changes applied, the `--project=chromium-desktop -g "five cold mobile" --workers=1 --retries=0` repeat passed all ten routes and all 50 visits. Medians were 2,573.91 ms for Maternity, 2,558.53 ms for Newborn, 2,568.28 ms for Family, 2,284.51 ms for Portfolio and 2,251.53 ms for the verified session. The highest LCP was 1,940 ms, the maximum JavaScript was 219,155 bytes and above-fold images peaked at 65,404 bytes. The scan blocked zero of 23 files. This establishes local performance only.

Both offline ZIPs were rebuilt after the two corrections. Use the following hashes for these final local checks. The new V1 archive passed the 43 package and release tests. The bounded archive passed the 39 selected recovery checks and the four-page Chromium withdrawal case. Neither ZIP has hosted qualification.

| SHA-256 after the corrections | Bounded 001 | V1 |
| --- | --- | --- |
| ZIP | `803c0e3a5a4bddd253369de28d74d47e704348457f3c50cb788dba9a8c08dbc9` | `1fe10751c59f3fcf7e614efede815d814263dd2deb01ec2a736d51cc7fe3a1d0` |
| API modules | `0b30068f824ce5f4c2289cddfaddfa53c9a43af8e6a4c3aaf835d1a496e41e57` | `8a745c5c87eca918c784936ff89350d10a8e3274cb71c6f32e22191e7ff157a9` |
| Web modules | `3e8c180997b0a71266380f479acf96e6d9b1553233edd94664282ba7914cd3ae` | `17b30f0200df82a5276390bbeba2e3d8ba231f0225eccb70962df9aa834d9816` |
| Assets | `fa3a66603b566d2cce8819f9ad039c026682a5df809c2d1aae6956e7f5f4a448` | `0c077b70c9fb0fe4a3bf3872e34fc3fc1900f9e7d2c6207c127eda90a992d09f` |

The final `legacy-write.config.ts` and `legacy-questionnaire.config.ts` selections passed 45 and four checks. The five-project repeat of `e2e/seo.spec.ts`, `e2e/portfolio.spec.ts`, `e2e/pricing.spec.ts` and `e2e/accessibility.spec.ts` passed 155 cases with five workers and zero retries. The artifact scan blocked zero of 32 files. Pixel and text comparisons of the five new Chromium pricing files with the 15 pages reviewed above found differences only on publication timestamp lines.

The final `RI_GET_PROFILE=release pnpm check` passed formatting, lint, type checking, 1,174 tests in 96 files and the production builds. The single opt-in diagnostic passed in the separate trial above. The final repository scan blocked zero of 723 files. T065i is complete locally. The parent T065 and the hosted rehearsals remain open.
