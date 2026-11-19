# Technical Plan: Radiant Images V1

**Feature**: `002-radiant-images-v1-intent`

**Created**: 2026-11-17

**Revised**: 2026-11-18, after all twenty-seven clarifications recorded in the specification on that date. The owner has confirmed the five answers that were first recorded as defaults (1.5 item 8).

**Status**: Draft for human review. This is the input to `/speckit.plan`. It authorizes no implementation.

**Governing documents**: [feature specification](./spec.md) · [constitution v1.0.0](../../.specify/memory/constitution.md) · [published privacy policy](https://radiantimagesct.com/privacy)

**Later decision, 2026-11-18.** This document preserves the original planning input. The subsequent owner decision supersedes D-10 and its release-default examples throughout this draft. The studio must serve approved edits to script-free readers and browsers within 60 seconds. The current [feature specification](./spec.md), [implementation plan](./plan.md) and [task list](./tasks.md) govern delivery, including the updated recovery, editor and capacity requirements.

## Inputs and reading guide

### Sources analysed

| Source | How it is used |
| --- | --- |
| [Feature specification](./spec.md) | Governs. Includes the owner clarification of 2026-11-17 that a client must verify their identity after opening the link, and the twenty-seven clarifications of 2026-11-18. |
| [V1 intent](./002-radiant-images-v1-intent.md) | Scope, the status of 001, and the open questions. The copy in `intent/` is byte-identical. |
| [Owner requirements PDF](<../../intent/photography_website_requirements_for_santi (1).pdf>) | The original Version 1 requirements. Overridden where the owner later decided otherwise. |
| [MVP technical specification](../../intent/Radiant-Images-MVP-Technical-Feature-Specification.md) and [website brief](../../intent/radiant-images-website-brief.md) | Background for what 001 built. |
| [001 plan](../001-radiant-images-website/plan.md), [data model](../001-radiant-images-website/data-model.md), [API contract 0.2.0](../001-radiant-images-website/contracts/openapi.yaml) and the code on this branch | The baseline this plan extends. |
| Published privacy policy | Binding. Read at the live address on 2026-11-17. Its text matches the repository source in `apps/web/app/routes/branding.tsx`. This feature amends one sentence of it (QR-006, D-17). |

The status of 001 items comes from the intent and from reading the code. No test suite was run to produce this plan.

### Status labels

- **Decided**: fixed by the specification or an owner decision.
- **Selected**: a choice made here because the specification delegates it to planning.
- **Proposed**: a default supplied here where the specification is silent. It needs confirmation.
- **Open**: needs an owner or reviewer decision before the dependent work starts.

Every label describes a design decision in this draft. None of them means that anything has been built or verified.

### What this plan adds

| Area | Built in 001 | Added by this plan | Specification |
| --- | --- | --- | --- |
| Client session details | Session type, date and notes exist only on the owner's client record | A private page where the client requests an emailed code, verifies, and reads their first name, session type, date and Rebekah's message. Owner controls for the message, the verification address and sharing | Story 1, FR-001 to FR-004 |
| Inquiry | A 14-field form with CAPTCHA, email-only delivery and a two-minute duplicate guard | Due date, preferred timeframe and children's details. Session type chosen from owner-managed types | Story 2, FR-005 to FR-008 |
| Public site | Home with decorative artwork and a gallery, three service pages, About, FAQ, Contact | Hero photograph, service area, a Portfolio page with a category filter, testimonials, social links, a description per page, structured business information | Story 3, FR-009, FR-010, FR-012, FR-013 |
| Owner administration | Pages and FAQ, pricing, gallery, banners, settings, templates, checklist, questionnaire, clients | Categories and session types, testimonials, Home and search content, social links | Story 4, FR-011 to FR-014 |
| Privacy policy | The text published on 2026-11-17 | One sentence amended so that Gmail sending covers a code the client requests (D-17) | QR-006 |
| Unchanged | Pricing, banners, owner sign-in, questionnaires, client emails, checklists, the portfolio upload pipeline, the standalone informational homepage | Nothing | QR-006 |

### Where the sources disagree

| Topic | Earlier source | Resolution used here |
| --- | --- | --- |
| Access to the client page | Intent: holding the link is enough | Specification: the link plus identity verification (FR-002) |
| Privacy policy | Intent, owner decision 3: this feature does not change the policy | Specification: one sentence is amended for client-requested verification (QR-006) |
| Client galleries | PDF sections 3 and 5: built into the site | Owner decision: delivered through Pixieset. Nothing is built |
| Saving inquiries | PDF section 2: ideally saved in the dashboard | Owner decision: emailed only. No inquiry list |
| Session types | MVP specification: a fixed set of three | Specification: owner-managed. The three service pages, their pricing and the header links stay fixed (FR-011) |
| Navigation | Brief: six header links | Specification: the header is unchanged and Portfolio is linked from Home (FR-009) |
| Home hero | Brief and 001: decorative stationery artwork | Specification: an owner-selected photograph leads on the application Home. The standalone informational homepage is untouched |
| Client portal | PDF section 8: Version 2 | Specification: only the read-only session summary |

---

## 1. Architecture choices

### 1.1 Baseline that does not change

The 001 architecture stays as it is:

- Two deployables: a static React single-page application on Cloudflare Workers Static Assets (`apps/web`) and one Hono API Worker (`apps/api`), with shared validation in `packages/shared`.
- D1 for relational data. R2 for portfolio media and recovery copies.
- The Gmail API for outgoing email, Turnstile on Contact, and Google sign-in with an owner allow-list and a bearer session.
- The four existing Durable Object classes, the scheduled maintenance and backup jobs, and the independent operations monitor.
- The toolchain: strict TypeScript, Node 24.14.0, pnpm 12.18.0, Vitest, Playwright.

### 1.2 Decisions

**D-01. Extend the existing system. Add no deployable, provider or runtime dependency.** (Selected)

- All work fits inside `apps/web`, `apps/api` and `packages/shared`. No new Worker, Durable Object class, binding, external service or third-party script is introduced.
- Why: the constitution requires a documented need for any new service. The usage target of $0 and the provider list in the privacy policy both continue to hold.

**D-02. A client proves their identity with a one-time access code that they request from the opened link. The code is emailed to the client's own address.** (Decided: who requests it, the lifetimes, that a new code replaces the earlier one, that the proof is an emailed 8-character code and what Rebekah sees of it, FR-002. Decided: the verification address and the address confirmation each time sharing is turned on, FR-001)

- What: a share is bound to one verification address. That is the email on the client record, unless Rebekah enters a separate verification address for that summary, for example when the address on the record is shared with another person. A separate verification address is used only for access-code messages. Her other client email still goes to the email on the client record. Each time she turns sharing on, she confirms the verification address belongs to that client alone. Admin tells her when another client record uses the same address, and does not block sharing for that reason (FR-001). The person who opens the link selects **Email me a code**. The application emails an 8-character code to the verification address and never shows that address. The client enters the code within 15 minutes, and that browser is then remembered for that link for 30 days. A new code replaces the earlier one, so only the most recent code for a link works. The client can end that remembered access from the summary page (FR-002).
- What Rebekah sees: each access-code message sent is listed in the client's email history, like her other client email, with the code left out. Admin shows no other verification activity, such as whether a code was used or how many browsers are remembered (FR-002).
- Why an emailed code: FR-002 requires proof of the identity bound to the record, and since the clarification of 2026-11-18 it names an emailed 8-character code as that proof. It rules out the link alone, typed details and another person's verification. The specification defines that identity as an individual email address, and only something delivered to that address proves control of it.
- Why the client requests it: the specification's clarification of 2026-11-18 requires it (FR-002). A client can verify on another device, or after the 30 days end, without waiting for Rebekah. A code that is used straight away can also expire within minutes.
- A code is sent only when the person selects the button. Opening the link sends nothing, so link previews and prefetching cannot trigger email.
- Cost:
  - The published policy says the Gmail connection forwards inquiries and sends owner-initiated client messages and questionnaire invitations. A code the client requests is none of these, so that sentence is amended before session sharing is turned on (D-17).
  - The API gains an operation that sends email without sign-in. Anyone holding the link can cause a code to be sent to the client, although they cannot read it. Such a request also ends a code the client has not used yet, and the client can request another (specification edge cases). The limits in 2.6 bound how many are sent, and each one is listed in the client's email history, where Rebekah can see it. Turning sharing off stops them, and sharing again issues a new link.
- Rejected:
  - Google sign-in for clients. The policy says Google sign-in is for the business owner. It would also exclude clients without a Google address.
  - Asking for a name, email address or session date. FR-002 says typed details are insufficient.
  - SMS or another email service. Either is a new provider that the policy does not list, with new cost.
  - A CAPTCHA on the client page. QR-003 forbids adding third-party scripts to private pages. The code request needs the link, which cannot be guessed (D-03), and the server limits requests and attempts.

**D-03. The private link is a 256-bit value that the server can derive again but never stores.** (Selected)

- What: the link is `/s/{token}`. The token is derived with HMAC-SHA-256 from the existing `AUTH_KEY` secret and the share's identifier, using a purpose label as `auth.ts` already does for its nonce and PKCE values. D1 stores only the SHA-256 hash of the token. Each new share has a new identifier, so sharing again after revocation produces a new link and the old one stays closed.
- Why: Rebekah can copy the same link again while it is shared (FR-001), yet no usable link exists in the database, logs or recovery copies (QR-003).
- Transport: the browser sends the token, access code and remembered-access value to the API in `POST` bodies only. They never appear in an API address.
- Consequence: rotating `AUTH_KEY` closes every session link, and Rebekah shares again.
- Rejected: storing the link (it would enter recovery copies), and showing it once only (Rebekah would have to revoke a link that is already delivered just to copy it again).

**D-04. Sharing state is not included in recovery copies. A restore closes every session link.** (Decided, QR-005)

- What: the client-facing message and the verification address are backed up. The link, access codes and remembered browsers are transient, like owner sessions today, and are cleared on restore.
- Why: Story 1 says a revoked link remains unavailable. A restore from a copy taken before the revocation would otherwise reopen it. This rule also keeps link hashes out of recovery copies.
- Cost: after a restore, Rebekah shares again and sends new links, and clients verify again.
- Rejected: revocation receipts in the recovery ledger. That adds a second ledger to protect a rare event.

**D-05. One owner-managed list of categories replaces the hard-coded tag and shoot-type lists.** (Selected)

- What: a `categories` table with two flags, "show in Portfolio" and "offer for inquiries", and an optional fixed link to one of the three established service pages. Photos and client records refer to a category by identifier.
- Why: FR-011 needs a type that can serve both purposes, a portfolio-only category, renames that keep associations, removal blocked while in use, and a way to withdraw an in-use entry without removing it. The link column keeps Maternity, Newborn and Family attached to their service pages and pricing however they are renamed.
- Renaming Maternity, Newborn or Family changes the name in the Portfolio filter, the inquiry form, photo tagging and client records. The header link text, the service page heading and the page address stay as they are (FR-011).
- Turning a flag off withdraws an entry Rebekah added from that use, and turning it on offers it again. Either flag or both can be off. An entry withdrawn from the Portfolio is not a filter or a tag for new photos. An entry withdrawn from inquiries is not an inquiry choice or a shoot type for new client records. Photos and client records that already use the entry keep it. Maternity, Newborn and Family keep both flags on (FR-011).
- General is not a row in this list and does not count toward the 20. A General photo has no category, and Rebekah can still save or re-tag a photo as General. General photos appear under all photos and in the Home gallery, and under no category filter (FR-010). Photos in a category withdrawn from the Portfolio also stay under all photos.
- Scope of change: the existing `tag` and `shootType` values are referenced over a hundred times across about 44 source and test files. This is the broadest refactor in the plan, which is why it sits in the foundation phase.
- Rejected: free-text labels on photos and clients (a rename would lose associations), and separate lists for portfolio categories and session types (a type used for both would be duplicated).

**D-06. The schema changes by a hand-reviewed, dependency-ordered copy-and-swap migration.** (Selected. Research required)

- Why: SQLite cannot alter or drop a `CHECK` constraint, so `gallery_images` and `clients` must be rebuilt to accept owner-managed categories. D1 always enforces foreign keys, and in SQLite dropping a table deletes its rows first, which runs `ON DELETE CASCADE`. Dropping `clients` while its dependants hold rows would therefore delete email history, checklist state, questionnaire invitations and answers.
- What: the migration copies `clients` and its four dependent tables to new tables, drops the old dependants before the old parent, then renames. It never drops a parent table that still has dependent rows. The migration is written and reviewed by hand, not taken as generated by `drizzle-kit`, and the schema snapshot is kept in step with it.
- Proof required before it is applied anywhere: a migration test on a populated database that compares row counts and content before and after and runs a foreign-key check, plus a rehearsal on a disposable remote D1 database. See phase 0.

**D-07. The existing public read model is extended. No new public read endpoint.** (Selected)

- What: `GET /public/bootstrap` gains categories, Home content, testimonials, social links and page descriptions. Photos carry a category identifier in place of a tag, or none for a General photo. The cache policy (`s-maxage=20`), the 25-second refresh in the visible page and the bulk-read admission coordinator are unchanged.
- Why: one request already feeds every public page and keeps the 60-second publication budget. Extending it keeps that budget and the front Worker's CPU profile.

**D-08. Owner editors save a whole list at once, with identifiers created in the browser.** (Selected)

- What: categories, testimonials and social links are each saved with one idempotent `PUT` that carries the complete list. This is the pattern the FAQ, pricing and template editors already use. Each save is one D1 batch that includes its audit record.
- Why: a failed save changes nothing (FR-014), and repeating a save cannot duplicate an entry (specification edge cases).

**D-09. The hero photograph is one of the published portfolio photos.** (Decided, FR-009)

- What: Home content stores a reference to a portfolio photo. With no hero selected, Home shows the existing decorative artwork. The hero is not repeated in the Home gallery. Rebekah can clear the hero, which returns Home to the decorative artwork. The photo chosen as hero cannot be deleted until she chooses another or clears the hero (FR-009).
- Why: a portfolio photo has already passed validation, metadata removal, the alternative-text requirement and the publication-permission rule. No second upload path is needed.
- The shared `HomeIntro` component and the homepage in `routes/branding.tsx` are not modified, because the standalone informational homepage must stay as it is (QR-006). The application Home gets its own hero component.

**D-10. Page titles, default descriptions and default structured business information are in the page source. Owner edits to them are applied in the browser.** (Decided: what readers that do not run page scripts receive, FR-013. Selected: the delivery mechanism)

- What: each marketing page has a distinct title and a distinct default description defined in code and present in the prerendered HTML, with a canonical address and a sitemap entry. When Rebekah has saved a description, the page replaces the default from the public read model.
- Structured business information is JSON-LD generated at build time and present in the prerendered HTML, so it is in the initial response and needs no browser JavaScript. It is built from approved default business details defined in code: the business name, the site address and the default service-area statement. Any other detail is included only when an approved value exists at build time. Otherwise the field is omitted. No sample or placeholder value is shipped.
- Every shipped value is also visible in the prerendered page. The default service-area statement is therefore defined once in code, shown in the prerendered Home, Newborn and Family pages, and used to seed the database.
- When the public read model differs from the defaults, for example after Rebekah changes the service area or adds social profiles, the browser replaces the JSON-LD from the same data that renders the visible content. The two agree before and after the read model loads.
- Why: this meets the 60-second rule with the current static architecture, and the web Worker stays free of content logic. All other owner-managed content (service copy, FAQ, pricing) already reaches the page in the browser. Putting the JSON-LD in the HTML means reading it does not depend on a service rendering the page.
- Consequence, accepted in FR-013: a search or link-preview service that does not run page scripts receives the titles, descriptions and business information shipped with the release, without Rebekah's later edits. Visitors and services that run page scripts receive her edits within 60 seconds. Rebekah approves the shipped titles, descriptions and business details for each release.
- Verification: the JSON-LD is read from the raw HTML response without running scripts, validated, and compared with the visible content (3.5, 3.8).
- Rejected: rewriting the HTML in the web Worker, or building pages from a content snapshot. Both put content logic and an API dependency into a Worker that 001 deliberately kept free of them. Generating the JSON-LD only in the browser was also rejected, because a reader that parses the HTML without running scripts would receive none.

**D-11. The Portfolio filter runs in the browser.** (Selected)

- What: the Portfolio page filters the photos already delivered by the public read model (at most 60). The selected category is kept in the address as `?category={id}`, so a filtered view can be linked and survives a reload. The canonical address stays `/portfolio`.
- Rejected: a server-side filter (extra reads for at most 60 rows), and one prerendered page per category (categories are owner-managed, so new pages would need a rebuild).

**D-12. Which inquiry fields apply is decided in the shared validation schema.** (Selected)

- What: the schema used by both the form and the API keeps a due date only for the Maternity and Newborn types, and children's details only for the Family type or when the visitor says children are taking part. Values that do not apply are dropped before the email is composed. The session type is a category identifier checked against the types currently offered.
- Why: the specification requires hidden values to be excluded from the email. Enforcing that on the server means a stale or altered form cannot leak them.

**D-13. Private links cannot be placed in email the application sends.** (Selected)

- What: the existing check that rejects questionnaire addresses in templates and composed messages is extended to session links. The same check guards recovery copies. Rebekah delivers the link herself, as FR-001 says.
- Why: client email history stores the sent subject and body. A pasted link would be stored there, which QR-003 forbids.

**D-14. The API contract for this release is version 0.3.0 in this feature's folder.** (Selected)

- What: `specs/002-radiant-images-v1-intent/contracts/openapi.yaml` is a complete copy of 0.2.0, carried forward and extended. The four places that load the contract are repointed in the foundation phase. Version 0.2.0 stays in the 001 folder as the record of what 001 delivered.

**D-15. Recovery copies move to format version 2, and version 1 copies are upgraded on restore.** (Decided: a copy made before the release stays restorable, and what a restore from it keeps, QR-005. Selected: format version 2 and the upgrade on restore. Research required)

- Why: restore currently rejects a copy whose tables or columns differ from the live schema. Without an upgrade step, every copy taken before the migration becomes unusable, which opens a gap in the 28-day restore window. QR-005 requires a copy made before the release to stay restorable until its 28-day cutoff.
- What: restore accepts version 1 and maps tags and shoot types to the seeded categories, so each photo keeps its tag and each client keeps its session type. A General photo keeps no category. The tables added in V1 return to their shipped default or empty state: `categories` holds the three seeded rows, `site_content` holds the shipped defaults, and `testimonials` and `client_session_details` are empty (QR-005).

**D-16. One coordinated cutover: migration, then API, then web. Session sharing ships switched off and is turned on separately.** (Decided: the rest of V1 can be released with session sharing off, what off covers, what must be in place before it is turned on and what resumes when it is, QR-006 and SC-001. Selected: the cutover order and the switch. Proposed: where the live delivery checks run)

- Why one cutover: the previous API cannot run on the migrated schema, and the previous web build cannot parse the extended read model. The existing API deployment job already applies migrations immediately before deploying.
- The application is not yet public, so no visitor is affected today. If it is public by release time, the cutover runs in an announced maintenance window.
- The switch is one deployment variable on the API Worker. Session sharing is off unless the variable explicitly enables it. A missing, empty or unrecognised value means off. `scripts/prepare-release.ts` is to write the variable into the release configuration from the production environment, as it writes the two origins today.
- For Rebekah while it is off: a request to turn sharing on is refused with `session_sharing_off`. The check runs first, so no link is created and nothing else changes. The session-details panel explains that session sharing is not available yet and offers no control to turn it on.
- For clients while it is off: every client-session operation returns the same `not_available` response as an unknown link. This covers a link Rebekah shared earlier and a browser that is already remembered. The check runs first, so no access code is created or emailed. The response stays neutral and does not say that session sharing is off (specification edge cases).
- Turning it off suspends access and deletes nothing. The client-facing message is kept. A summary that Rebekah left shared works again with the same link when session sharing is turned on, and so does a remembered browser that has not expired. The 30 days keep running while session sharing is off (QR-006, specification edge cases).
- Why a switch: QR-006 lets Stories 2 to 4 be released before the amended policy is published. Google's review of the current policy text then cannot hold back the inquiry, public-site and owner-update work.
- Turning it on is an API deployment with the variable set. It needs no migration and no new web build. It happens only after the amended policy is live (D-17) and the access-code delivery evidence is recorded (SC-001).
- Delivery evidence: before session sharing is turned on, at least 10 predeclared live access-code requests are made, and every one must be received at its verification address within 5 minutes. Rejected and uncertain sends are assessed separately (SC-001). A task in the 002 task list records the evidence. Like the policy task (D-17), it may remain open at a release only while session sharing is off and the off behaviour has been verified for that release. The checks run on the private target with the switch on, before the application is opened to the public (Proposed, item 9 in 1.5).

**D-17. The policy's Gmail-use sentence is amended, and the amended policy is published before session sharing is turned on.** (Decided: the amendment, what waits for it and when it is published, QR-006)

- What: the `PrivacyPolicy` component in `apps/web/app/routes/branding.tsx` changes in two places. The sentence that says what `gmail.send` is used for gains verification codes that a client requests for their own shared session link. The "Last updated" date changes. The rest of the policy and the informational homepage stay as they are, and the Gmail permissions requested do not change.
- Why: a code the client requests is not an owner-initiated message, so the current sentence would be inaccurate once a client can request a code (D-02).
- How it is published: the change is its own pull request. A push to `main` that touches `branding.tsx` starts the existing branding workflow, which tests, publishes and then verifies the public site. Keeping the change separate means its publication date does not depend on the rest of this feature.
- Order: session sharing is turned on only after the amended policy is live (D-16). A task in the 002 task list records that it is. That task may remain open at a release only while session sharing is off and the off behaviour has been verified for that release. Policy approval and publication remain a prerequisite for turning session sharing on. The delivery-evidence task follows the same rule (D-16). Every other release gate still applies: the release gate allows no other open task, and verifying the off behaviour is one of those tasks.
- Owner input: Rebekah approves the final wording. The amended text is published as soon as she approves it (QR-006).
- Google's review: the data-access review is in progress against the current text. If it is still open when the amended text is published, the review is told about the added use, and a task in the 002 task list records that it was. Turning session sharing on does not wait for the review's outcome on the amended wording (QR-006). 001 task T066 still gates launch as before.

### 1.3 How a client reaches their session details

1. Rebekah opens the client record, writes the client-facing message and checks the verification address. It is the email on the client record unless she enters a separate verification address (FR-001). Admin tells her when another client record uses the same address.
2. She turns sharing on, confirming each time that the address belongs to that client alone (FR-001). Admin shows the private link. She copies it and sends it herself.
3. The client opens the link. The page shows no client information and offers to email an access code. Opening the page sends nothing.
4. The client selects **Email me a code**. The API checks that the summary is shared and that the request limits allow another code. It then emails a code to the verification address through the existing Gmail connection and records the send in the client's email history with the code omitted. That entry is the only verification activity Admin shows. The new code replaces any earlier one for the link (FR-002). The page confirms the request in the same words for everyone and never shows the address.
5. The client types or pastes the code within 15 minutes. The API checks that the summary is shared, that the code is the most recent one for this link and is unused and unexpired, and that the verification address has not changed since sharing.
6. On success the page shows the first name, session type, session date and message. The browser keeps a remembered-access value for this link only, for 30 days.
7. Every later load sends the link and that value. The API checks the sharing state again each time, so an edit appears on the next load and revocation takes effect on the next request.
8. On another device, or after the 30 days, the client requests a new code from the same link. Rebekah is not involved.
9. The summary page offers a control that ends remembered access in that browser. The browser then returns to step 3. Other remembered browsers and the link are unaffected (FR-002).

| Situation | What the link shows |
| --- | --- |
| Shared, and the browser is not yet verified or the client ended remembered access in it | The offer to email a code, then the code field. No client information |
| Shared, browser verified | The four summary fields. A missing date or empty message omits that line |
| Not shared, unknown or altered link, deleted client, after a restore, or while session sharing is off (D-16) | "This page is not available." The response is identical in every case |
| Verification address changed: a separate address entered, changed or removed, or the client's email changed while no separate address is entered | Not available, until Rebekah shares again and the new recipient verifies. Changing the client's email while a separate address is entered closes nothing |
| A code that is wrong, already used, more than 15 minutes old or replaced by a newer code | One identical refusal. The client can request a new code |
| A request limit is reached, including 10 wrong codes for the link within 10 minutes | A message to wait. Nothing about the client. After 10 wrong codes a correct code is refused as well, until the 10 minutes have passed. The code works afterwards if it has not expired or been replaced (FR-004) |
| The code email was not sent, or its outcome is unknown | The page says so, and the client can request another code. Nothing is resent automatically |
| The summary cannot be loaded | A retry option. No partial details |

### 1.4 Constitution alignment

"Pass" means design evidence exists. It does not claim implementation evidence.

| Principle | Status | Evidence or open item |
| --- | --- | --- |
| I. Verifiable business value | Pass | Four prioritized stories, each independently testable. No booking, payment or client-account capability. Mailbox receipt is checked separately from provider acceptance, for inquiries (SC-002) and for access-code messages (SC-001) |
| II. React and Workers with explicit boundaries | Pass | D-01. Handlers, services and persistence stay separate. The web Worker keeps no domain logic (D-10) |
| III. Test-driven development | Pass | Section 5 puts tests and observed failures before dependent implementation |
| IV. End-to-end verification | Pass | New journeys run on the real local stack. Only Gmail, Turnstile and Google use test adapters |
| V. Protect clients and photographs | Open | The policy amendment must be approved and published before session sharing is turned on (D-16, D-17). The policy audit and the privacy checks in section 3 must pass |
| VI. Accessible, fast, discoverable | Open | The design questions are settled: what readers that do not run page scripts receive, and structured business information in the initial HTML (FR-013, D-10). Two checks must pass before this leaves Open: the JSON-LD verified in the raw HTML response (phases 5 and 7), and the manual keyboard and screen-reader review (phase 7) |
| VII. Operable and reproducible delivery | Open | D-06 and D-15 await research. The open 001 release tasks still apply |

### 1.5 Decisions needing confirmation

The specification's clarifications of 2026-11-18 settled seven items that were listed here. They are now marked Decided:

- Who requests the access code, and how long verification lasts (D-02).
- What a restore does to session links (D-04).
- Where the hero photograph comes from (D-09).
- What renaming a linked type changes (D-05).
- What a reader that does not run page scripts receives after Rebekah edits search metadata (D-10).
- Most of the limits in 2.6, which now have a requirement as their source.

Three more answers changed decisions that were not listed here: withdrawing an in-use category or session type (D-05), the permission confirmation for testimonials (2.1 and 3.2), and releasing the rest of V1 with session sharing off (D-16, D-17).

Two follow-up decisions on the same date are recorded as well. Item 3 below is resolved. What session sharing being off covers, and the condition for releasing with it off, are fixed in D-16 and D-17.

Five further answers were recorded in the specification on the same date:

- A recovery copy made before the release stays restorable (D-15). Item 4 below is resolved.
- After 10 wrong codes for one link within 10 minutes, further attempts are refused until the 10 minutes have passed (2.6). FR-004 leaves the remaining request limits to planning.
- A photo can still be saved or re-tagged as General (D-05).
- The text formats in 2.6 are fixed (FR-003, FR-012, FR-013).
- A client can end remembered access in a browser (1.3, 2.3, 2.4).

The specification first recorded each of the five as a default applied without a reply. The owner confirmed all five as recorded on 2026-11-18. Item 8 below is resolved.

Four more answers were recorded in the specification on the same date:

- A new access code replaces the earlier one, so only the most recent code for a link works (D-02, 2.6). Item 2 below now covers the code format only.
- Each time Rebekah turns sharing on, she confirms that the verification address belongs to that client alone. Admin tells her when another client record has the same address, and does not block sharing (D-02, 2.3).
- The amended policy is published as soon as Rebekah approves the wording. If Google's review is still open then, the review is told about the added use. Turning session sharing on does not wait for Google's outcome (D-17). Item 1 below is resolved.
- When session sharing is turned on again, a summary Rebekah left shared and a remembered browser that has not expired work again (D-16).

The last five answers were recorded in the specification on the same date:

- The verification address is the email on the client record unless Rebekah enters a separate verification address, and changing whichever is in use closes sharing (D-02, 2.1, 2.3). This plan had already made that choice. It is now Decided.
- Each access-code message is listed in the client's email history with the code left out, and Admin shows no other verification activity (D-02, 2.3). The owner view of a share no longer returns when a code was last requested, its status or the number of remembered browsers.
- Before session sharing is turned on, every one of at least 10 predeclared live access-code requests must be received within 5 minutes (D-16, 3.8, phase 7). Item 9 below is new.
- The access code has 8 characters of letters and digits (2.6). Item 2 below is resolved.
- Rebekah can clear the hero, which returns Home to the decorative artwork and lets that photo be deleted (D-09, 2.3).

| # | Decision | Default in this plan | If decided otherwise | Decided by |
| --- | --- | --- | --- | --- |
| 1 | When the amended policy is published (D-17) | Resolved on 2026-11-18. It is published as soon as Rebekah approves the wording. If Google's review is still open then, the review is told about the added use and that is recorded. Turning session sharing on does not wait for Google's outcome (QR-006) | Not applicable. Waiting for Google's review to finish against the current text first is no longer an option | Owner |
| 2 | The access-code format (2.6) | Resolved on 2026-11-18. The code has 8 characters of letters and digits. Either letter case is accepted, and characters that are easily confused are not used (FR-002). The 32-character set stays a choice of this plan | Not applicable. A 6-digit number is no longer an option | Owner |
| 3 | Structured business information for readers that do not run page scripts (D-10) | Resolved on 2026-11-18. It ships as JSON-LD in the initial HTML, generated at build time from approved business details (FR-013) | Not applicable. The earlier default, generated in the browser only, is withdrawn | Owner |
| 4 | Recovery copies taken before the migration (D-15) | Resolved on 2026-11-18. A copy made before the release stays restorable until its 28-day cutoff and is upgraded on restore (QR-005) | Not applicable. Accepting that older copies cannot be restored is no longer an option | Owner |
| 5 | Policy reading for the new content | The summary is disclosed only to the verified client it belongs to. Testimonials are published only after Rebekah confirms the client's approval in Admin (FR-012). Apart from the D-17 sentence, the policy text does not change | If the owner wants the policy to describe either, that is a further policy change outside this feature | Owner |
| 6 | A mailbox link in Admin, and a Pixieset link on the client page | Not included. The specification does not ask for them | Each is a small addition | Owner |
| 7 | Pixieset plan coverage | Unverified, and outside this application | None for this plan | Owner |
| 8 | Confirmation of the five answers that the specification first recorded as defaults: recovery copies made before the release (D-15), the limit on wrong codes for one link (2.6), the General tag (D-05), the text formats (2.6) and ending remembered access in a browser (2.3) | Resolved on 2026-11-18. The owner confirmed all five as recorded | Not applicable. No decision is revised | Owner |
| 9 | Where the live access-code checks for SC-001 run (D-16) | On the private target with the switch on, before the application is opened to the public. They use synthetic client records, designated test mailboxes and a predeclared ledger, as the 001 live inquiry runs did | If the application is already public when the checks are due, they need a deployment with the switch on that no client can reach. That is a second private deployment, which D-01 does not include | Owner and reviewer |

### 1.6 Deliberately not built

An inquiry list or mailbox access. An in-application client gallery. Client accounts or client sign-in. Automatic expiry or reminders for session links. A session-link placeholder in email templates. Any client-triggered email other than the access code. A view of verification activity in Admin beyond the access-code entries in email history. Social widgets, analytics or any new third-party script. A new service page, pricing section or header link for an added session type. Additional administrators.

---

## 2. Interfaces & models

### 2.1 Data model (D1)

| Table | Change | Fields and rules | In recovery copies | Removed with the client |
| --- | --- | --- | --- | --- |
| `categories` | New | `id`. `name`, 1 to 40 characters, unique ignoring case. `sort_order`, unique. `show_in_portfolio`. `offer_for_inquiries`. Either flag or both can be off on an entry Rebekah added, which withdraws it from that use without removing it. Up to 20 rows. `service_key` is empty or one of `maternity`, `newborn`, `family`; it is unique and never changes. Seeded with the three linked rows, both flags on. A linked row cannot be removed or have a flag turned off | Yes | Not applicable |
| `gallery_images` | Changed | `tag` is replaced by `category_id`, an optional reference to `categories` with deletion restricted. Empty means General, which Rebekah can still choose when she saves or re-tags a photo (FR-010). Order, alternative text and dimensions are unchanged | Yes | Not applicable |
| `clients` | Changed | `shoot_type` is replaced by `session_type_id`, a required reference to `categories` with deletion restricted | Yes | The record itself |
| `client_session_details` | New | `client_id` (primary key). `client_message`, plain text up to 2,000 characters. `recipient_email`, an optional separate verification address. It must be a valid email address and is used only for access-code messages (FR-001). `updated_at` | Yes | Yes |
| `client_session_links` | New | `id`. `client_id`, unique. `token_hash`. `recipient_hash`, a keyed hash of the verification address at the time of sharing. `created_at`. A row exists only while the summary is shared | No | Yes |
| `client_session_codes` | New | `link_id` (primary key, so a new code replaces the previous one, FR-002). `code_hash`, keyed. `requested_at`. `expires_at`, 15 minutes after the request. `used_at` | No | Yes |
| `client_session_grants` | New | `grant_hash` (primary key). `link_id`. `created_at`. `expires_at`. One row per remembered browser | No | Yes |
| `testimonials` | New | `id`. `quote`, 1 to 600 characters of plain text. `attribution`, 1 to 80 characters of plain text. `sort_order`, unique. `permission_confirmed_at`, required, and set again when the quote or attribution changes. No reference to a client record. Up to 12 rows | Yes | Not applicable |
| `site_content` | New, single row | `hero_image_id`, an optional reference to `gallery_images` with deletion restricted. Rebekah can clear it (FR-009). `home_intro_md`, safe Markdown. `service_area`, plain text. `social_links`, a JSON list with plain-text labels. `page_descriptions`, a JSON object keyed by page. `updated_at` | Yes | Not applicable |

Unchanged: `pricing_packages` (still keyed by the three service keys), `page_content`, `site_config`, `faq_entries`, `banners`, the questionnaire tables, `client_emails`, `inquiry_dedupe`, and `sessions`. `rate_limit_windows` gains group names only. `audit_events` gains action names only. `client_emails` keeps its columns: an access-code send adds a row with no template and no questionnaire invitation (FR-002). There is still no table for inquiry content.

Rules that follow from the model:

- The verification address is the separate address when one is entered, otherwise the client's email (FR-001). Entering, changing or removing the separate address deletes the link in the same transaction, which closes access. So does changing the client's email while no separate address is entered. Changing the client's email while a separate address is entered deletes nothing (specification edge cases).
- Codes and remembered browsers belong to a link. Turning sharing off deletes the link, and they are removed with it. Ending remembered access in one browser removes that browser's entry only (FR-002).
- The summary is read at request time from the client record, the category name and the client-facing message. No copy of it is stored.
- Removing a category is refused while a photo, a client, a service page or pricing refers to it. The database restricts the deletion as a second safeguard.
- A category with the Portfolio flag off cannot be newly chosen as a photo's tag. One with the inquiries flag off cannot be newly chosen as an inquiry type or a client's shoot type. A photo or client record that already refers to it keeps it and can still be saved.
- A photo may have no category, which is General. Rebekah can choose General when she saves or re-tags any photo, and General is never a Portfolio filter (FR-010).
- The hero reference can be cleared. A photo cannot be deleted while it is the hero, and can be once Rebekah chooses another hero or clears it (FR-009).
- A testimonial does not refer to a client record. Deleting a client leaves it published until Rebekah removes it (QR-005).

Lifecycle additions:

- Client deletion needs no new code path for the live data, because the new client tables cascade. The restore step that filters out deleted clients must include `client_session_details`.
- The backup table list gains `categories`, `client_session_details`, `testimonials` and `site_content`, in parent-first order. The transient list gains the three link, code and grant tables.
- Scheduled maintenance removes expired codes and expired remembered browsers.

### 2.2 Shared validation schemas (`packages/shared`)

| Schema | Change |
| --- | --- |
| Category | New. Name, order, the two flags and the read-only service key |
| Public read model | Extended with `categories`, `home`, `testimonials`, `socialLinks` and `pageDescriptions`. Photos carry `categoryId`, which is empty for a General photo |
| Inquiry | `sessionTypeId` replaces the fixed shoot type. New optional `dueDate`, `preferredTimeframe`, `childrenParticipating` and `childrenDetails`. Applicability is enforced as in D-12 |
| Client | `sessionTypeId` replaces the fixed shoot type |
| Gallery upload and edit | `categoryId` replaces the fixed tag. It is optional, and empty means General (FR-010) |
| Session share | New. Owner view of the share, which carries no verification activity (FR-002). The details save, with an optional separate verification address (FR-001). The share switch, the client summary, and the four client requests |
| Testimonial, Home content, social links, page descriptions | New. The hero is optional and can be cleared (FR-009). The Home introduction is safe Markdown. Quotations, attributions, the service area and social labels are plain text (FR-012, FR-013) |
| Template helpers | The questionnaire-link check becomes a private-link check that also covers `/s/`. The `{{shootType}}` placeholder expands to the category name |
| Constants | The three service keys remain for service pages and pricing. The gallery tag list is removed. The limits in 2.6 are added |

The client summary schema is strict and has exactly four fields: `firstName`, `sessionType`, `sessionDate` (may be empty) and `message` (may be empty).

### 2.3 HTTP API (contract 0.3.0)

All responses keep the existing error shape of `code`, `message`, optional `fields` and optional `retryable`.

**Client session (no sign-in)**

Every response carries `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer`.

| Operation | Request | Success | Other outcomes |
| --- | --- | --- | --- |
| `POST /client-session/view` | The link token, and the remembered-access value if the browser has one | `verification_required`, or `verified` with the summary | 404 `not_available`. 429 `rate_limited` |
| `POST /client-session/request-code` | The link token | 202 `code_requested`. The body is identical for every caller and never contains the verification address | 404 `not_available`. 429 `rate_limited`, with the time to wait. 502 `email_not_sent` (retryable, and the code is discarded). 504 `email_outcome_unknown` |
| `POST /client-session/verify` | The link token and the access code | `verified`, with the summary and a remembered-access value and its expiry | 400 `verification_failed` for a wrong, used, expired or replaced code, always with the same body. 404 `not_available`. 429 `rate_limited` |
| `POST /client-session/forget` | The link token and the remembered-access value | 204. This browser is no longer remembered. Other remembered browsers and the link are unaffected (FR-002) | 404 `not_available` |

A code or remembered-access value issued for one link is never accepted for another.

After 10 wrong codes for one link within 10 minutes, `verify` returns 429 `rate_limited` for that link until the 10 minutes have passed, including for a correct code. The code is not used up and stays usable until it expires or a newer code is requested (FR-004).

While session sharing is off (D-16), all four operations return 404 `not_available`, including for a link that was shared earlier and a browser that is remembered. The check runs first, so no access code is created or emailed.

The code request is the only client operation that sends email. Each call sends at most one message, and nothing is resent automatically. If Gmail accepts the message but its history record cannot be saved, the client still receives 202, because the code has been delivered. The failure is recorded for the health signal, so the missing email-history entry (FR-002) can be reconciled as for an owner-initiated send.

**Owner (bearer session; 401 without one, 403 for a non-owner)**

| Operation | Purpose | Notable outcomes |
| --- | --- | --- |
| `GET /admin/clients/{id}/session-share` | The message, the verification address and whether it is a separate address, how many other client records use that address, whether session sharing is on for the release, the sharing state, and the link while shared. It returns no verification activity: nothing about when a code was requested or used, or how many browsers are remembered (FR-002) | 404 for an unknown client |
| `PUT /admin/clients/{id}/session-details` | Save the client-facing message and the optional separate verification address (FR-001) | 400 with field errors, including a separate address that is not a valid email address. Entering, changing or removing the separate address closes the active link, and the response says so |
| `PUT /admin/clients/{id}/session-share` | Turn sharing on, which requires the "address belongs to this client alone" confirmation each time (FR-001), or off | 400 when the confirmation is missing, with nothing shared. Repeating either request has the same effect as making it once. Turning sharing on after it was off returns a new link. While session sharing is off (D-16), turning sharing on returns 409 `session_sharing_off` before a link is created or anything else changes |
| `GET /admin/categories`, `PUT /admin/categories` | Read and save the complete category list. Turning a flag off withdraws an entry from that use without removing it | 400 with field errors, including a blank or duplicate name, more than 20 entries, and a flag turned off on a linked entry. 409 `category_in_use` naming each blocked entry and what uses it, with nothing changed |
| `GET /admin/testimonials`, `PUT /admin/testimonials` | Read and save the complete, ordered list. A new entry, or one whose quote or attribution has changed, must carry a fresh permission confirmation | 400 with field errors, including a missing confirmation, with nothing published |
| `GET /admin/site-content` | Home content, page descriptions and social links for the editors | None beyond the common ones |
| `PUT /admin/home` | Hero photo, or none to clear the hero (FR-009), introduction and service area | 400 for an unknown photo or text over its limit |
| `PUT /admin/page-descriptions` | The description for each marketing page. Empty means the built-in default | 400 for length, or for a description that matches another page's saved or default description |
| `PUT /admin/social-links` | The complete, ordered list of labelled links | 400 for an address that is not a plain `https` address |

**Changed operations**

| Operation | Change |
| --- | --- |
| `GET /public/bootstrap` | Extended as in D-07 |
| `POST /inquiries` | Accepts the fields in 2.2. A session type removed or withdrawn since the form opened returns a field error, and nothing is sent |
| `/admin/gallery` (list, upload, edit) | `categoryId` replaces `tag`. An empty `categoryId` saves the photo as General (FR-010) |
| `DELETE /admin/gallery/{id}` | 409 `image_in_use` while the photo is the Home hero. It can be deleted once Rebekah chooses another hero or clears it (FR-009) |
| `/admin/clients` (list, create, edit, detail) | `sessionTypeId` replaces `shootType`, and the type name is returned. Changing a client's email closes an active link when that email is the verification address, and closes nothing when a separate verification address is entered |
| `POST /admin/clients/{id}/emails`, `PUT /admin/templates` | Reject any private application link, not only questionnaire links |

Request limits use the existing rate-limit store. The values are in 2.6.

### 2.4 Web routes

| Route | Prerendered | Indexing | Purpose |
| --- | --- | --- | --- |
| `/portfolio` | Yes | Indexed, in the sitemap, own title and description | All photos with a filter per category shown in the Portfolio. General photos, and photos in a category withdrawn from the Portfolio, stay under all photos and under no filter. An empty category says so and offers the full collection. A linked category offers its service page and the inquiry action |
| `/s/:token` | No | `noindex`, `no-store`, `no-referrer`. Excluded from the sitemap and disallowed in `robots.txt` | The client session page. Served through the same private-route handling as `/admin` and `/q/` |
| `/admin/categories`, `/admin/testimonials`, `/admin/site` | No | Not indexed | The new editors. `/admin/site` holds Home, including choosing and clearing the hero, page descriptions and social links |
| `/` | Yes | Unchanged | Adds the hero, the editable introduction, the service area, a Portfolio link and testimonials |
| `/maternity`, `/newborn`, `/family` | Yes | Unchanged | Newborn and Family show the service area. Galleries filter by the linked category |
| `/contact` | Yes | Unchanged | The new inquiry fields |
| `/admin/clients/:id`, `/admin/gallery`, `/admin` | No | Not indexed | The session-details panel, the category selector with its General choice, and links to the new editors. The panel has a field for the separate verification address and shows no verification activity. Access-code messages appear in the email history on the same record (FR-001, FR-002). While session sharing is off, the panel explains that it is not available yet and offers no control to turn it on (D-16) |
| Every public marketing page | Unchanged | Unchanged | Social links in the footer. A section with no entries is not rendered and leaves no space |

The six header links, the questionnaire route and the standalone informational homepage are unchanged. The policy page changes in one sentence (D-17).

Client page behaviour:

- The page offers **Email me a code** and sends nothing until it is selected. After a request it shows the code field, says that the code works once within 15 minutes, and says when another can be requested. After a further request it tells the client to use the most recent message, because the earlier code no longer works (FR-002). It never shows the address the code was sent to.
- The access-code field is a single input that accepts paste and browser autofill, so entering the code does not depend on memory or transcription (WCAG 2.2 success criterion 3.3.8).
- A code has 8 characters and is accepted in either letter case (FR-002), with or without the separator.
- After 10 wrong codes for the link within 10 minutes, the page asks the client to wait and accepts no code until the 10 minutes have passed. It says nothing about the client (FR-004).
- The remembered-access value is kept in the browser's local storage for that link only. The summary itself is held in memory and never stored.
- The verified page offers a control that ends remembered access in this browser. It removes the stored value, and the page returns to the offer to email a code. Other remembered browsers and the link are unaffected (FR-002).
- The message is shown as plain text with line breaks. It is not rendered as Markdown or HTML, and addresses in it are not turned into links (FR-003).

### 2.5 Email messages

| Message | Trigger | Content | Stored |
| --- | --- | --- | --- |
| Inquiry | A visitor submits the form | The existing fields, the session type name, and each new field that applies | Not stored. Only the short-lived duplicate-check hash remains, as today |
| Access code | The person who opened a shared link selects **Email me a code**. It is sent to the verification address (FR-001) | Fixed wording: the client's first name, the 8-character code, that it works once within 15 minutes, and that the message can be ignored if they did not ask for it. It contains no link | In client email history with `[access code omitted]` in place of the code, with the Gmail message identifier (FR-002) |

No other email is added. Nothing is sent on a schedule, and the access code is the only message a client action can trigger.

### 2.6 Limits

A limit or text format with a requirement as its source is Decided. The request limits for one network (IP) address are **Selected**, because FR-004 leaves the remaining request limits to planning. The access-code format is Decided by FR-002, and the 32-character set that implements it is **Selected**.

| Item | Limit | Source |
| --- | --- | --- |
| Client-facing message | Up to 2,000 characters of plain text. Line breaks are kept, and a web address is shown as text | FR-001, FR-003 |
| Separate verification address | Optional. A valid email address, used only for access-code messages | FR-001 |
| Access code | Single use. Valid for 15 minutes | FR-002 |
| Access-code format | 8 characters of letters and digits. Either letter case is accepted, and characters that are easily confused are not used | FR-002 |
| Access-code character set | 32 unambiguous letters and digits | Selected |
| Access codes for one link | A new code replaces the previous one, so only the most recent code works | FR-002 |
| Remembered browser | 30 days, then a new code is needed | FR-002 |
| Wrong access codes for one link | After 10 in 10 minutes, further attempts for that link are refused until the 10 minutes have passed, including a correct code. The code stays usable until it expires or a newer code is requested | FR-004 |
| Client page requests for one network (IP) address | 30 views and 10 code attempts in 10 minutes | Selected |
| Access-code requests for one link | One a minute and 5 a day | FR-004 |
| Access-code requests for one network (IP) address | 5 in 10 minutes | Selected |
| Category name | 1 to 40 characters, unique ignoring case | FR-011 |
| Categories and session types | Up to 20 in total | FR-011 |
| Testimonial | Quote 1 to 600 characters. Attribution 1 to 80 characters. Both are plain text. Up to 12 testimonials | FR-012 |
| Social links | Up to 8. Label 1 to 40 characters of plain text. A plain `https` address | FR-012 |
| Home introduction | Up to 1,200 characters of safe Markdown, the format the service descriptions and FAQ answers already use | FR-013 |
| Service area | 1 to 200 characters, plain text | FR-013 |
| Page description | 50 to 160 characters, different on every page | FR-013 |
| Preferred timeframe, children's details | Up to 2,000 characters each | FR-006 |
| Due date | A real calendar date no more than 18 months ahead. Past dates are accepted | Specification edge cases |
| Portfolio | 10 MiB, 40 megapixels, 60 photos | QR-004, unchanged |

---

## 3. Non-functional requirements

### 3.1 Performance

| Requirement | Target | Verified by |
| --- | --- | --- |
| Populated Portfolio page and verified session page | Primary content and operable controls within 3 seconds, as the median of five cold visits under the 001 Mobile Acceptance Profile | The extended performance suite (QR-002) |
| Core Web Vitals on public pages | LCP at most 2.5 s, INP at most 200 ms, CLS at most 0.1 at the 75th percentile, for mobile and desktop separately | Lab checks before launch, stated as lab results. Field data when there is enough |
| Publication delay | A saved public change is visible within 60 seconds, including cache age. The one exception is search metadata for readers that do not run page scripts, which receive what shipped with the release (FR-013, D-10) | End-to-end checks for each new editor (FR-014) |
| Page weight, carried from 001 | Initial compressed script at most 250 KiB on public routes. Image transfer above the fold at most 500 KiB | The performance suite |
| Home hero | Not lazy-loaded, preloaded, with reserved dimensions so the layout does not shift | The performance suite and a layout check |
| API reads | Every JSON `GET`, including the new ones, under 500 ms at the 95th percentile. The same target for the client-session view, verify and forget operations. The code request waits for Gmail and is bounded by the existing 4-second mail deadline | The existing API latency profile, which reads its operation list from the contract |
| Front Worker CPU | Within the Free plan's 10 ms target. The public read model stays behind the bulk-read coordinator | A private deployed rehearsal (phase 7) |

### 3.2 Security and privacy

- Every new owner operation is authenticated and authorized on the server by the existing `/admin/*` guard. Each is tested without a session, with an expired session and with a non-owner session.
- The client page discloses nothing before verification. The summary contains only the four fields in 2.2. Tests seed marker text in owner notes, questionnaire answers and email history and assert it never appears in any client-session response.
- A link, code or remembered-access value for one client grants nothing for another.
- The code request needs a valid link, sends no more email than the limits in 2.6 allow, and returns the same body to every caller. No client-session response or client page contains the verification address.
- Each access-code message sent is listed in the client's email history with the code omitted. Admin shows no other verification activity. A test asserts that the owner view of a share returns nothing about when a code was requested or used, or how many browsers are remembered (FR-002).
- A separate verification address receives access-code messages only. Owner-initiated client email and questionnaire invitations still go to the email on the client record (FR-001).
- Guessing a code is bounded for each link. After 10 wrong codes within 10 minutes, every further attempt is refused until the 10 minutes have passed, and the refusal says nothing about the client (FR-004).
- Unknown, altered, revoked and deleted links return one identical response, so the response cannot show whether a client exists.
- Private links, access codes and remembered-access values are absent from logs, audit records, email history, recovery copies and test artifacts. The test-output sanitizer and the artifact privacy gate are extended to cover them.
- Inquiry content, including the new fields, is not written to the database, logs, recovery copies or test artifacts. A test submits marker values and searches all of those for them.
- Private pages send `noindex`, `no-referrer` and `no-store`, and are absent from the sitemap. Access control does not rely on those instructions.
- No third-party script is added to any page. Turnstile stays on Contact only.
- Owner-entered text is validated on the server with the existing safe-text rule. The Home introduction is rendered through the existing safe Markdown component, as service descriptions and FAQ answers are. The client-facing message, the service area, testimonial quotations and attributions, and social labels are plain text rendered through React (FR-003, FR-012, FR-013). Social links are ordinary `https` links.
- Testimonials require a recorded confirmation by Rebekah that the client approved the quotation and the attribution, and a new confirmation when either changes (FR-012). Portfolio permission rules, metadata removal and upload limits are unchanged.

**Policy conformance.** This feature amends one sentence of the published policy, the `gmail.send` statement below, and its "Last updated" date (D-17). Every other statement is unchanged and constrains the design.

| Published statement | Consequence for this plan |
| --- | --- |
| Inquiry form contents are forwarded by email and are not saved as an inquiry record | The new inquiry fields are transient |
| Questionnaire answers and client records are private to authorized business access. Identity may be verified before private information is disclosed | The summary is disclosed only to the verified client it belongs to, only while shared, and only the four fields |
| Google sign-in is for the authorized business owner. Visitors do not need to connect a Google account | No Google sign-in for clients |
| `gmail.send` is used to forward inquiries and to send owner-initiated client messages and questionnaire invitations | Amended to add verification codes that a client requests for their own shared session link (D-17). The access code is the only client-triggered email. No scheduled email |
| Client email history stores the sent subject and body with questionnaire links omitted | Access-code sends are recorded with the code omitted (FR-002). Private links cannot be put in application email (D-13) |
| The application does not read inbox messages | No inquiry list and no mailbox access |
| Cloudflare, Google and Pixieset are the service providers | No new provider. No data is exchanged with Pixieset |
| Turnstile processes anti-abuse information when the inquiry form is used | No CAPTCHA on the client page |
| Security logs avoid inquiry bodies, client contact details, questionnaire answers and raw invitation links | Logs also exclude session links, codes and client-facing messages |
| Recovery copies are ineligible for restore at 28 days, with removal targeted at 30 days and receipt cleanup at 31 | The same rules cover the new backed-up tables |

A check at each release walks the full published policy text against the delivered behaviour. It also confirms that the amended sentence is live before session sharing is turned on (SC-006). Item 5 in 1.5 records the two topics the policy does not otherwise describe: the client session page and published testimonials.

### 3.3 Reliability and recovery

- Every owner save is one atomic D1 batch that includes its audit record. A failed save leaves the previous publication or sharing state intact. The editor keeps the draft and explains the next step.
- Sharing and revoking are idempotent.
- Email outcomes follow the existing rules: confirmed, definitely not sent, or uncertain. There is no automatic resend, and an uncertain outcome is never reported as success. A new access code is sent only when the client requests one.
- Deleting a client removes the session details, link, codes and remembered browsers with the record, and writes the deletion receipt as today. A restore applies the deletion ledger before access resumes. A testimonial is not part of a client record and stays published (QR-005).
- A restore closes every session link (D-04). It accepts version 1 recovery copies until their 28-day cutoff, keeps each photo's tag and each client's session type, and returns content added in V1 to its shipped default or empty state (D-15, QR-005).
- The recovery rehearsal and the operations monitor are extended to the new tables.
- Migration and rollback: a fresh application backup and a D1 Time Travel bookmark are taken before the migration. Rollback restores to that bookmark under the existing recovery runbook and redeploys the previous Worker versions. The migration is rehearsed on a disposable remote database first.

### 3.4 Accessibility and usability

- WCAG 2.2 AA on the Portfolio page, the client page and every new admin screen (QR-001).
- Checked at 320, 768 and 1280 pixels with no horizontal scrolling.
- Automated scans are supplemented by keyboard and representative screen-reader review. A clean scan alone is not accepted.
- Specific obligations: the Portfolio filter announces the selected category and the result. Form errors are announced and linked to their fields. Conditional inquiry fields are announced when they appear. The code-request confirmation, verification errors and the unavailable message are announced. Focus stays visible and is never hidden behind fixed content.
- Rebekah completes the SC-004 walkthrough without help.

### 3.5 Search and discoverability

- Each marketing page, including Portfolio, has a distinct title, a description that is distinct both as shipped and after Rebekah's edits, a canonical address and a sitemap entry (SC-006).
- A reader that does not run page scripts receives the titles, descriptions and structured business information shipped with the release. Rebekah's edits reach visitors and readers that run page scripts within 60 seconds (FR-013, D-10).
- Home, Newborn and Family show the approved service-area statement. The default statement names Connecticut only, and it is the same text in the prerendered pages, the shipped JSON-LD and the seed. No town is named until Rebekah supplies it.
- Structured business information is JSON-LD in the initial HTML response of each page that carries it, readable without running scripts. It uses only approved business details that are also visible on the page, never sample values, and it omits an optional field whose value is not known (FR-013, D-10).
- Private pages never appear in the sitemap.

### 3.6 Compatibility

- Browser and device coverage follow 001: current and previous major versions, and the release matrix defined in the 001 plan. The client verification journey and the Portfolio filter are added to the journeys checked in each cell.
- Existing public routes, the questionnaire route, pricing from one published revision across web, print and PDF, banner rules, client emails, checklists and questionnaire invitations behave as before (QR-006). The existing suites are the regression check.

### 3.7 Observability and audit

- Each new owner action writes an audit record with the actor, action, entity and outcome: sharing on and off, a details save, a verification-address change, and saves of categories, testimonials, Home content, page descriptions and social links.
- Code requests, verification successes, failures and rate-limit refusals on the client page are recorded with sanitized outcome codes only, and never as owner actions. They are operational records. Admin does not display them, so the access-code entries in email history remain the only verification activity Rebekah sees (FR-002).
- Audit detail keeps the existing allow-list of a short code, a count and a duration. It never holds message text, addresses, links or codes.
- The daily health signal gains a failure count for session sharing, access-code delivery and verification, alongside inquiry, sign-in and image publication.

### 3.8 Verification approach

| Layer | Scope for this feature |
| --- | --- |
| Shared schema unit tests | Category rules, inquiry applicability and date rules, limits, the private-link check |
| API integration tests on local D1 and R2 | Every new and changed operation, authorization, atomicity, rate limits, deletion, restore, and the migration on populated data |
| Contract tests | Every response validated against contract 0.3.0 |
| Component tests | The inquiry form's conditional fields, the client page states, the Portfolio filter, the editors |
| End-to-end on the real local stack | The four story journeys with their failure and recovery paths, on mobile and desktop Chromium for each pull request and on Chromium, Firefox and WebKit nightly and before release |
| Raw-response checks | Each marketing page fetched without running scripts: the JSON-LD is present and valid, contains no sample or placeholder value, and every value matches the visible content (D-10) |
| Separate live checks | Mailbox receipt of inquiries (SC-002). Mailbox receipt of access-code messages before session sharing is turned on (SC-001, D-16). The human cohort (SC-003) and the owner walkthrough (SC-004) |

Each test uses a fresh browser context, unique data and a controlled clock. Routine runs send no real email. Access codes are read from the existing synthetic mail adapter.

### 3.9 Cost and capacity

- Usage stays within the included Cloudflare allowances. No paid tier is selected.
- Scale assumptions are unchanged: one owner, up to 200 client records, up to 60 photos, up to 20 inquiries a day. The new lists and the access-code emails are bounded by the limits in 2.6.

---

## 4. Repo structure

No package or deployable is added. `+` marks a new file and `~` marks a changed one.

```text
apps/
├── api/
│   ├── src/
│   │   ├── index.ts                         ~ mounts the new routes, rate-limit groups
│   │   ├── scheduled.ts                     ~ expires codes and remembered browsers, health counts
│   │   ├── db/
│   │   │   ├── schema.ts                    ~ new and changed tables
│   │   │   ├── migrations/0004_*.sql        + hand-reviewed copy-and-swap (D-06)
│   │   │   ├── migrations/meta/             ~ snapshot and journal
│   │   │   └── seed.ts, local-seed.json     ~ categories and default site content
│   │   ├── routes/
│   │   │   ├── clientSession.ts             + view, request code, verify, forget
│   │   │   ├── public.ts, inquiries.ts      ~
│   │   │   └── admin/
│   │   │       ├── categories.ts            +
│   │   │       ├── testimonials.ts          +
│   │   │       ├── siteContent.ts           + Home, page descriptions, social links
│   │   │       ├── sessionShare.ts          + details, share switch
│   │   │       └── clients.ts, gallery.ts, templates.ts, clientMessages.ts   ~
│   │   └── services/
│   │       ├── categories.ts                +
│   │       ├── testimonials.ts              +
│   │       ├── siteContent.ts               +
│   │       ├── sessionShare.ts              + owner state, link derivation
│   │       ├── clientSession.ts             + code issue and email, verification, remembered access, summary
│   │       ├── publicContent.ts, inquiry.ts, clients.ts, clientMessages.ts, images.ts   ~
│   │       └── backup.ts                    ~ table lists, format version 2, upgrade (D-15)
│   └── tests/
│       ├── categories, testimonials, site-content, session-share, client-session, migration   +
│       └── inquiries, public, clients, gallery, db, security, operations, recovery-rehearsal   ~
└── web/
    ├── app/
    │   ├── root.tsx, routes.ts              ~
    │   ├── routes/public/
    │   │   ├── portfolio.tsx                +
    │   │   ├── s.$token.tsx                 + client session page
    │   │   └── home.tsx, contact.tsx        ~
    │   ├── routes/admin/
    │   │   ├── categories.tsx, testimonials.tsx, site.tsx   +
    │   │   └── clients.$id.tsx, clients.tsx, gallery.tsx, dashboard.tsx   ~
    │   ├── routes/branding.tsx              ~ one policy sentence and its date (D-17); homepage unchanged
    │   ├── components/
    │   │   ├── HomeHero.tsx, Testimonials.tsx, SocialLinks.tsx   +
    │   │   ├── PortfolioFilter.tsx, StructuredData.tsx, SessionSharePanel.tsx   +
    │   │   ├── Gallery.tsx, PublicLayout.tsx, ServicePage.tsx   ~
    │   │   ├── forms/InquiryForm.tsx, forms/ClientFields.tsx   ~
    │   │   └── HomeIntro.tsx                unchanged (shared with the standalone site)
    │   └── lib/
    │       ├── clientSession.ts             + requests and remembered access
    │       └── metadata.ts, bootstrapScript.ts, publicContent.ts   ~
    ├── worker.ts, wrangler.toml, public/_headers   ~ treat /s/* as a private route
    ├── react-router.config.ts               ~ prerender /portfolio
    ├── scripts/sitemap.ts, scripts/security.ts   ~ sitemap, robots, prerender count
    └── tests/                               + and ~ to match the components above; branding.test.tsx for D-17
packages/
└── shared/
    ├── src/
    │   ├── constants.ts, templates.ts       ~
    │   └── schemas/
    │       ├── category.ts, sessionShare.ts, testimonial.ts, siteContent.ts   +
    │       └── content.ts, inquiry.ts, client.ts, gallery.ts, common.ts, template.ts   ~
    └── tests/                               + and ~
e2e/
├── client-session.spec.ts, portfolio.spec.ts, site-content.spec.ts   +
├── inquiry, clients, gallery, seo, security, accessibility, performance specs   ~
└── worker.ts, adapter.ts, providers.ts, performance-data.ts, fixtures/   ~
scripts/
├── privacy-gates.ts, sanitize-test-output.ts   ~ cover session links, codes, remembered access
├── prepare-release.ts, release-gate.ts      ~ read the 002 task list as well as 001; session-sharing switch and its policy and delivery-evidence tasks (D-16, D-17)
├── cloudflare-recovery-rehearsal/           ~ new tables
└── tests/                                   ~ contract path, privacy gates, release gate
specs/002-radiant-images-v1-intent/
├── 002-radiant-images-v1-plan-intent.md     this draft
├── spec.md, 002-radiant-images-v1-intent.md, checklists/   existing
├── plan.md, research.md, data-model.md, quickstart.md   produced by /speckit.plan
├── contracts/openapi.yaml, contracts/README.md   contract 0.3.0 (D-14)
└── tasks.md                                 produced by /speckit.tasks
```

The four files that load the contract are `apps/api/tests/helpers/app.ts`, `scripts/tests/contracts.test.ts`, `scripts/tests/contract-declarations.test.ts` and `e2e/performance.spec.ts`.

`deploy-api.yml` passes one more environment variable, the session-sharing switch (D-16). The workflows in `.github/workflows/` need no other change. Test configurations that use the synthetic mail adapter set the switch on. `apps/web/branding.json` and `apps/web/wrangler.branding.jsonc` are not touched. The existing branding deployment publishes the amended policy (D-17).

---

## 5. Sequencing

### 5.1 Order and dependencies

```text
Phase 0  Confirm decisions and research        blocks everything
Phase 1  Design artifacts (/speckit.plan)      blocks implementation
Phase 2  Foundation                            blocks every story
Phase 3  Story 1: session details (P1)   ┐     independent of each other
Phase 4  Story 2: inquiry detail (P1)    ┘     after phase 2
         Checkpoint A: both P1 stories demonstrable
Phase 5  Story 3: public discovery (P2)
Phase 6  Story 4: owner updates (P2)           its API can start alongside phase 5;
                                               its checks need phase 5's pages
         Checkpoint B: full V1 scope
Phase 7  Hardening and release evidence
```

Rules for every phase, from the constitution:

- Write the test first and watch it fail for the intended reason before implementing.
- Contract and shared schema come before handlers, and server behaviour before the screens that use it.
- End-to-end tests run against the real local application, API, D1 and R2. Only Gmail, Turnstile and Google are replaced by test adapters.

### 5.2 Phase 0: confirm decisions and research

No application code is written in this phase.

| Step | Work | Result |
| --- | --- | --- |
| 0.1 | The owner approves the wording of the amended policy sentence. Publication follows as soon as it is approved, as its own pull request (D-17, step 3.6) | Approved wording |
| 0.2 | The owner and reviewer settle the items in 1.5 that are still open: 5, 6, 7 and 9 | Recorded decisions |
| 0.3 | Prove the D-06 migration on a populated local database and a disposable remote D1 database: row counts, content, foreign-key check, behaviour when a statement fails, rollback to a Time Travel bookmark | A recorded, repeatable procedure |
| 0.4 | Design and test the version 1 to version 2 upgrade for recovery copies (D-15) | A recorded approach |
| 0.5 | Confirm that JSON-LD in the prerendered HTML, and its replacement in the browser, are accepted under the existing hashed content security policy in Chromium, Firefox and WebKit | Recorded result |
| 0.6 | Confirm no new runtime dependency is needed. Pin and audit any that is | Recorded result |

Exit: no item in 1.5 remains open without an explicit deferral, and the constitution check is repeated.

### 5.3 Phase 1: design artifacts

Run `/speckit.plan` with this draft to produce `plan.md`, `research.md`, `data-model.md`, contract 0.3.0 with its traceability table, and `quickstart.md`. Then run `/speckit.tasks`.

Exit: the artifacts are reviewed and the task list orders tests before the work that depends on them.

### 5.4 Phase 2: foundation

| Step | Work | Covers |
| --- | --- | --- |
| 2.1 | Contract 0.3.0 and the shared schemas for categories, the extended read model and the limits. Repoint the four contract loaders | D-07, D-14 |
| 2.2 | Migration 0004 and the schema definition, with the populated-data migration test | D-05, D-06 |
| 2.3 | The categories service. Move gallery, clients, templates, seeds and performance fixtures from fixed tags and shoot types to categories. A General photo becomes a photo with no category | FR-010, FR-011 groundwork |
| 2.4 | Backup and restore: table lists, the deleted-client filter, the transient list, format version 2 and the upgrade | D-04, D-15, QR-005 |
| 2.5 | Privacy tooling: the sanitizer and artifact gate patterns, and a test helper that reads synthetic mail | QR-003 |
| 2.6 | Web plumbing: private handling for `/s/*`, `robots.txt`, headers, and the prerender, sitemap and metadata entries for `/portfolio` | QR-003, FR-013 groundwork |

Exit: the existing 001 suites pass on the new schema with no change a visitor can see, and the contract tests pass.

### 5.5 Phase 3: Story 1, session details (P1)

| Step | Work |
| --- | --- |
| 3.1 | Owner API: save details, including the optional separate verification address, and reject one that is not a valid email address. Share and revoke idempotently, and return the same link while shared. Close the link when the verification address changes: a separate address entered, changed or removed, or the client's email changed while no separate address is entered. Changing the client's email while a separate address is entered closes nothing. Refuse to turn sharing on without the address confirmation, with nothing shared, and report when another client record uses the same verification address (FR-001). The owner view returns no verification activity (FR-002). While session sharing is off, refuse to turn sharing on with `session_sharing_off` before a link is created (D-16). Authorization tests |
| 3.2 | Client API: view, request a code, verify and forget. The uniform unavailable response. The code request: one response for every caller, the address never returned, the code sent to the separate verification address when one is entered and to the client's email otherwise (FR-001), the email outcomes, the redacted history record (FR-002) and the request limits. Wrong, used, expired and replaced codes, with the clock moved past 15 minutes and past 30 days. A second request ends the first code (FR-002). A code or remembered access from another link. Rate limits, including 10 wrong codes for a link: a correct code is then refused until the 10 minutes have passed, and works afterwards if it has not expired or been replaced. Forgetting one browser, with other remembered browsers and the link still working. The marker-text check for owner-only data. Client deletion. Restore. Session sharing off: every operation is unavailable, including for a link shared earlier and a remembered browser, and no code is created or sent. Access resumes when it is turned on again, for a summary left shared and for a remembered browser that has not expired |
| 3.3 | The session-details panel on the client record, including the separate verification address field, the address confirmation each time sharing is turned on, the notice when another client record uses the same address, and its explanation while session sharing is off. The panel shows no verification activity, and access-code messages appear in the client's email history (FR-002) |
| 3.4 | The client page: its states, requesting a code and requesting another, the prompt to use the most recent message, paste and autofill, retry, forgetting the browser, and the response headers |
| 3.5 | End-to-end: the two-client exercise from the specification on mobile and desktop, with an accessibility scan and keyboard pass |
| 3.6 | The policy amendment as its own pull request: the amended sentence and date, with the policy page test extended to check them (D-17). It is merged as soon as Rebekah approves the wording, which can be ahead of the rest of this phase. If Google's data-access review is still open when it is published, the review is told about the added use and that is recorded |

Exit: every SC-001 disclosure case passes locally. FR-001 to FR-004 are covered. The live mailbox check for SC-001 is a release activity in phase 7, before session sharing is turned on.

### 5.6 Phase 4: Story 2, inquiry detail (P1)

| Step | Work |
| --- | --- |
| 4.1 | Shared schema: the new fields, applicability and the date rules |
| 4.2 | API: the email includes each applicable field and excludes hidden ones. A removed or withdrawn session type is rejected. The marker-value check that nothing is saved in the database, recovery copies or logs |
| 4.3 | The form: conditional fields, preserved input, and the error summary |
| 4.4 | End-to-end: newborn and family inquiries, a change of type, an invalid date, a failed CAPTCHA and an uncertain delivery |

Exit: FR-005 to FR-008 are covered. The live mailbox check for SC-002 is a release activity in phase 7.

**Checkpoint A.** Both P1 stories can be demonstrated on the private target.

### 5.7 Phase 5: Story 3, public discovery (P2)

| Step | Work |
| --- | --- |
| 5.1 | The read model and Home against seeded content: hero, the decorative artwork when no hero is selected, introduction, service area, Portfolio link, testimonials, footer social links, and sections omitted when empty |
| 5.2 | The Portfolio page: filter, return to all photos, the empty category, the empty collection, a single photo, General photos under all photos only, and an image that fails to load |
| 5.3 | Metadata: a distinct shipped title and description in each page's source, saved descriptions applied in the browser, canonical addresses, sitemap and `robots.txt`. Structured business information: JSON-LD in the prerendered HTML, checked in the raw response without running scripts, validated, compared with the visible content, and replaced in the browser when owner content differs from the defaults |
| 5.4 | End-to-end and the performance profile for the populated Portfolio |

Exit: FR-009, FR-010 and the visitor side of FR-012 and FR-013 are covered. The SC-003 path works from Home.

### 5.8 Phase 6: Story 4, owner updates (P2)

| Step | Work |
| --- | --- |
| 6.1 | Categories: the API and editor for add, rename, reorder, blocked removal, and withdrawing and re-offering an entry. The selectors in gallery tagging, client records and the inquiry form, including the General choice when a photo is saved or re-tagged |
| 6.2 | The testimonials editor, including the permission confirmation for a new or changed quotation or attribution |
| 6.3 | The Home and search editor (choosing and clearing the hero, introduction, service area, page descriptions) and the social links editor. A photo that is the hero cannot be deleted until Rebekah chooses another or clears the hero (FR-009) |
| 6.4 | Failure behaviour: a failed save keeps the publication and the draft. The 60-second publication check for each editor |
| 6.5 | End-to-end: the owner walkthrough from SC-004 |

Exit: FR-011 to FR-014 are covered.

**Checkpoint B.** The full V1 scope is implemented.

### 5.9 Phase 7: hardening and release evidence

- The full browser matrix at 320, 768 and 1280 pixels.
- Manual keyboard and screen-reader review of the new journeys (SC-005).
- The performance profile for the populated Portfolio and the verified session page, and the API latency profile with the new operations.
- Security headers, the artifact privacy gate, and the marker-text and marker-value checks.
- The recovery rehearsal: delete a client, restore an older copy, confirm the link stays closed, and restore a version 1 copy. After that restore, photos keep their tags, clients keep their session types, and content added in V1 is at its shipped default or empty state (QR-005).
- A private deployed rehearsal for front Worker CPU.
- The policy audit against the full published text at each release (SC-006).
- For a release with session sharing off, verification on the deployed target that sharing is refused with `session_sharing_off`, that session links are unavailable and that no access-code email is sent. This is a task of its own, and it must be closed for the policy task or the delivery-evidence task to stay open (D-16, D-17).
- On the deployed release, the raw HTML response of each marketing page fetched without running scripts, with its JSON-LD validated against the approved business details and the visible content (FR-013).
- Confirmation that the amended policy is live before session sharing is turned on and, if Google's data-access review was still open when it was published, the record that the review was told about the added use (D-16, D-17).
- Before session sharing is turned on, the live access-code delivery check: at least 10 predeclared requests, each received at its verification address within 5 minutes. Every started request is counted, rejected and uncertain sends are assessed separately, and provider acceptance alone does not count as receipt (SC-001). One link sends at most five codes a day, so the requests are spread over at least two shared summaries of synthetic client records and paced within the limits in 2.6.
- Live and human evidence: mailbox receipt of inquiries (SC-002), the visitor cohort (SC-003) and the owner walkthrough (SC-004).
- `quickstart.md`, the acceptance record, and the release gate reading both task lists.

### 5.10 Gates outside this sequence

These are not re-planned here and still block launch:

- The open 001 tasks: T001, T023, T025, T057, T058, T060, T061, T063, T066 and T067.
- Content from Rebekah: the hero photograph, testimonials with client approval, social profile addresses, the approved service-area wording, and her approval of the default page titles, descriptions and business details shipped with the release.
- The owner's check that the Pixieset plan covers what she needs.

These two may remain open at a release only while session sharing is off and the off behaviour has been verified. They still block turning session sharing on, and every gate above still applies (QR-006, SC-001, D-16, D-17):

- The policy amendment: Rebekah's approval of the wording and its publication. If Google's data-access review, which is still open under 001 task T066, has not finished when the amendment is published, the review is also told about the added use and that is recorded. Turning session sharing on waits for no outcome from the review on the amended wording (D-17).
- The access-code delivery evidence: at least 10 predeclared live requests, every one received within 5 minutes (SC-001, D-16).

### 5.11 Story coverage

| Story | Priority | Phases | Requirements | Success criteria |
| --- | --- | --- | --- | --- |
| 1. Read my shared session details | P1 | 2, 3, 7 | FR-001 to FR-004 | SC-001, SC-005 |
| 2. Send an inquiry with enough detail | P1 | 2, 4, 7 | FR-005 to FR-008 | SC-002 |
| 3. Explore local photography | P2 | 2, 5, 7 | FR-009, FR-010, FR-012, FR-013 | SC-003, SC-005, SC-006 |
| 4. Make routine updates | P2 | 2, 6, 7 | FR-011 to FR-014 | SC-004 |
