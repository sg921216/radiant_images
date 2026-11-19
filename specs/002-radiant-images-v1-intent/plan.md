# Implementation plan for Radiant Images V1

Branch `002-radiant-images-v1-intent` · 2026-11-18 · Constitution 1.0.0

## Summary

Extend the existing photography site in four independently demonstrable increments. The two P1 journeys are a booked client reading a narrowly scoped session summary after email verification, and a visitor sending the owner enough information to reply. The P2 journeys are discovering photography through Portfolio and keeping public content current from Admin. The [feature specification](./spec.md) governs the [planning intent](./002-radiant-images-v1-plan-intent.md), including the later clarifications on throttled resends and Portfolio inquiry links.

## Technical context

| Area | Decision and budget |
| --- | --- |
| Runtime and boundaries | Strict TypeScript 5.9.3, Node 24.14.0 and pnpm 12.18.0. React 19.3.1 and React Router 7.18.5 produce prerendered marketing HTML and private application routes on Workers Static Assets. Hono 4.13.18 runs the modular API on a separate Worker. Zod 4.6.7 supplies shared validation. Drizzle 0.45.4 describes D1. The lockfile pins Wrangler 4.162.0, Vitest 4.1.12 and Playwright 1.65.1. Recheck supported versions at implementation. |
| Hosting and cost | Reuse D1, private R2 media/recovery storage, existing Images processing, four Durable Object classes, scheduled maintenance and the independent monitor. One owner, up to 200 clients, 60 published photos and 20 inquiries/day. Keep within included usage at a target of $0. The 001 account-capacity and CPU gates still apply. |
| Identity and delivery | Server-enforced owner allow-list and inactivity expiry. Client verification uses the existing Gmail send connection, a per-share code and a per-browser grant. Google owner login and Contact Turnstile keep their existing scope. Pixieset remains the external delivery system. |
| Public delivery | One bounded public bootstrap read. Shared-cache freshness 20 s, visible-tab refresh 25 s and refresh on return. Budget 60 s from commit to public visibility including cache age. Eight prerendered marketing routes. Private session requests and responses bypass caching. |
| Performance | Portfolio and the verified session page each have a 3 s median usability budget over five cold visits. Public initial compressed JS ≤250 KiB, above-fold images ≤500 KiB. Public field p75 targets by device class are LCP ≤2.5 s, INP ≤200 ms and CLS ≤0.1. JSON GETs and session view/verify/forget p95 <500 ms. The access-code send uses the existing 4 s Gmail deadline. Verify front Worker CPU against the 10 ms Free target on the private deployment. [001 measurement profile](../001-radiant-images-website/plan.md#mobile-acceptance-profile-sc-004) |
| Test boundaries | Vitest and React Testing Library for behavior, Worker integration on local D1/R2, OpenAPI compatibility checks and Playwright across the real stack. Only external providers have controlled substitutes. Synthetic identities and approved non-sensitive media throughout. |

## Constitution check

Evaluate against [Constitution 1.0.0](../../.specify/memory/constitution.md). PASS describes the design. OPEN identifies work with a named checkpoint before the affected behavior can ship.

| Principle | Before research | After design and outstanding evidence |
| --- | --- | --- |
| I. Verifiable business value | PASS · four stories with measurable outcomes | PASS · checkpoints A and B below map FR-001–014 to SC-001–006. Book / Inquire opens Contact. Preserve separate dispatch and receipt measures, one pricing revision and the uncertain-delivery recovery flow. |
| II. React and Workers | PASS · existing deployables and storage are sufficient | PASS · [contract](./contracts/README.md) binds API, shared schemas and React. Public reads reuse the coordinator. 001 T001 and the private CPU rehearsal still govern capacity. |
| III. TDD | PASS · executable work has a required red step | PASS · for foundation as well as each story, demonstrate a behavior failure, implement, run green and refactor. Review records command and observed outcome. Start with migration, privacy and contract cases. |
| IV. Full-stack E2E | PASS · real API and isolated storage with provider adapters | PASS · [quickstart](./quickstart.md) covers success, refusal, retry and restore. Isolate each test, control time, use semantic locators and retrying assertions. Record manual and live evidence separately. |
| V. Client and photo protection | OPEN · policy and receipt gates | OPEN for activation · [data lifecycle](./data-model.md) limits every disclosure, protects keys, redacts history and excludes sharing from backups. Require negative path and artifact scans, owner approval, live policy publication and mailbox evidence. |
| VI. Accessibility, speed and search | OPEN · browser CSP, raw HTML and human review | OPEN for acceptance · the research probe resolves JSON-LD delivery. Verify the built and deployed pages, performance budgets, WCAG 2.2 AA, keyboard and representative screen readers. Supply owner-approved content. |
| VII. Reproducible operations | OPEN · migration, v1 restore and cutover | OPEN for delivery · [research](./research.md) establishes the migration and recovery approach. Rehearse the actual reviewed migration, both backup versions, ledger replay, coordinated rollback and release checks before deployment. |

The design requests no constitutional exception. Policy approval, human acceptance and deployed evidence have named owners and gates. They do not imply a planning clarification or a release pass.

## Project structure

| Location | Work in the implementation phase |
| --- | --- |
| `packages/shared/src/schemas/`, `constants.ts`, `templates.ts` within that package's source | Model categories, inquiry normalization, session DTOs, content limits, allowed formats and private-link rejection. Keep fixed service keys for navigation/pricing. |
| `apps/api/src/db/`, `services/`, `routes/`, `middleware/` and `scheduled.ts` under `apps/api/src/` | Hand-review migration 0004 and its journal/snapshot. Put rules and atomic operations in services, transport in routes, external delivery in the existing Gmail adapter, expiry in scheduled maintenance. Extend backup/restore, deletion filters, admission and audit. |
| `apps/web/app/routes/`, `components/` and `lib/` under `apps/web/app/` | Public Portfolio, enhanced Contact and application Home, private session page, share panel and content editors. Share transport and validation. Render the summary only from an authorized response. |
| `apps/web/worker.ts`, `apps/web/wrangler.toml`, `apps/web/public/_headers`, prerender and web build scripts | Private fallback and headers for `/s/*`. Include Portfolio in HTML, metadata and sitemap. Preserve the standalone informational homepage. |
| `apps/{api,web}/tests/`, `packages/shared/tests/`, `e2e/`, `scripts/tests/` | Shared rules, migrations, Worker integration, contract compatibility, UI behavior, browser journeys, recovery and privacy checks. |
| `scripts/prepare-release.ts`, `scripts/release-gate.ts`, privacy scripts and the API/web deploy workflows | Both preparation jobs evaluate the same candidate sharing mode and task lists. Emit the flag only in API configuration. Include `/s/*` in both `apps/web/wrangler.toml` and the generated production web `assets.run_worker_first` list. Extend the test-output sanitizer and privacy gate. |
| `specs/002-radiant-images-v1-intent/` | This plan, [research](./research.md), [data model](./data-model.md), [OpenAPI 0.3.0](./contracts/openapi.yaml), [route and requirement traceability](./contracts/README.md) and [quickstart](./quickstart.md). The tasks command produces the implementation backlog later. |

## Delivery sequence and acceptance

| Order | Deliverable and dependency | Exit evidence |
| --- | --- | --- |
| 0–1 · research and design | Resolve D-01–17, design the versioned contract, migration, lifecycle and controls. Record owner decisions deferred to release. | This document and linked Phase 0/1 artifacts, with proof scope recorded in research. |
| 2 · foundation | Establish failing contract, migration, restore and privacy tests. Implement schemas, contract loading, migration and seeds, category IDs, v2 recovery and private route plumbing. Repoint the four consumers listed in the contract guide. | Populated migration preserves rows and constraints. Eligible v1 backup restores correctly. Existing 001 suites green on the new schema. |
| 3 · private summary (P1) | Owner details and sharing, client view/request/verify/forget, email outcomes, redacted history, scoped storage, private headers and accessible screens. | FR-001–004, SC-001/005. Two synthetic identities, edits, exact expiry and throttle boundaries, cross-link isolation, forget, revoke, delete, restore and off/on. |
| 4 · inquiries (P1) | Can proceed alongside 3 after foundation. Current session-type lookup, conditional fields and dates, canonical email projection, preserved drafts and CAPTCHA/recovery. | FR-005–008, SC-002. Compare synthetic mail with the visible applicable fields and search persistent stores and diagnostics for markers. **Checkpoint A** demonstrates both P1 journeys. |
| 5 · discovery (P2) | Public read model, application hero and gallery, Portfolio filter, service/pricing/Contact paths, testimonials, social footer, metadata and JSON-LD. | FR-009/010/012/013, SC-003/005/006. Cover linked, custom offered, portfolio-only, withdrawn, empty and General cases. |
| 6 · owner publication (P2) | Editor APIs can start alongside 5. Verify publication against the finished visitor routes. Whole-list updates, dependency errors, hero restriction, permission changes, safe drafts and audit. | FR-011–014, SC-004. Owner walkthrough and each editor's 60 s publication timing. **Checkpoint B** covers all four stories. |
| 7 · acceptance and release | Run unchanged 001 journeys as regressions. Record full browser, human, live mailbox, raw-HTML, cost/CPU, policy and operational evidence. | QR-001–006, SC-001–006 and inherited release gates. Switch rules below apply to every release. |

PRs must cover mobile and desktop Chromium smoke, with the full Chromium, Firefox and WebKit matrix nightly and before release. Current CI runs the full matrix on PRs. Check 320/768/1280 px, record exact versions and repeat the inherited N/N−1 desktop and physical-device matrix for release. Forbid focused tests, keep one diagnostic retry maximum, fail on flakiness. Keep diagnostic artifacts for at most seven days after the privacy gate. On private journeys suppress sensitive captures before they are written. Admit a trace only through verified sanitization. Test adapters and reset controls exist only in the isolated harness.

## Cutover and release authority

1. Close the applicable 001 gates and establish the candidate versions, known-good web/API pair, D1 bookmark, verified recovery copy and independent ledger. Keep ingress, mutations and maintenance writers quiescent through cutover. Use a maintenance window if the application has opened.
2. Apply migration 0004, deploy API 0.3.0 with `SESSION_SHARING_ENABLED` default off, then deploy matching web assets. Purge or age out the old bootstrap and stale HTML, reload old tabs and verify a fresh direct load against the live contract before reopening. Old web bundles and the previous API expect the 001 schema. For rollback, restore the matching database and both builds while detached. Reconcile R2 media and the independent deletion ledger and invalidate transient access before reopening.
3. Verify off on the privately deployed release candidate before promotion. Bind its evidence to the exact build, origins, schema and switch value. Recheck after deploying and before opening ingress. An authenticated enable request returns `409 session_sharing_off` without creating a share. All four client operations return neutral `404 not_available`, even with a prior share and remembered grant. No code is created or mailed. A release toggle preserves shared rows and expiry clocks. Explicit owner revocation and restore close links permanently.
4. Publish the single approved Gmail-use sentence and updated date in a separate branding PR as soon as Rebekah approves. If Google's review is open then, notify it and record the notification. The existing T066 launch gate stands. Use the isolated private target and designated mailboxes for the predeclared SC-001 live test. Public activation requires a live amended policy and receipt of every one of at least ten requests within five minutes. Enabling the API flag after these checks requires no web build or migration.
5. The release gate must read 001 and 002 independently. Only the two explicitly identified 002 policy and delivery-evidence tasks may remain open, and only for an off release with its own deployed off check closed. Scope task IDs to their feature. Reject a missing list, missing evidence item, or any other open gate. Owner-approved photos, permissions, copy and business details, Pixieset coverage and the ten 001 tasks still gate launch. Those tasks are T001, T023, T025, T057, T058, T060, T061, T063, T066 and T067.

## Complexity tracking

The additional persistence is limited to shared categories, owner-managed content, private details and transient proof of access. The broad category migration preserves existing relationships. Keeping earlier recovery copies usable and the release switch reversible justifies the migration rehearsal and the separate restore path. D-01–17 and the alternatives considered are recorded in [research](./research.md).
