# Radiant Images V1 — Technical Feature Specification

**Feature**: `002-radiant-images-v1`, branching from `001-radiant-images-website`.

**Sources, in order of precedence**:

1. `intent/photography_website_requirements_for_santi (1).pdf` — "Photography Website: Version 1 Requirements & Future Roadmap". This is the ground truth.
2. [Radiant Images MVP Technical Feature Specification](Radiant-Images-MVP-Technical-Feature-Specification.md)
3. [Radiant Images Website Brief](radiant-images-website-brief.md)

Where sources disagree, the PDF wins, except where the owner decisions below override it. Each conflict is listed in [Known unknowns](#known-unknowns-and-clarification-need) with the resolution used here.

**Owner decisions, 2026-11-17.** These override the PDF:

1. **Client photo delivery stays with Pixieset.** Rebekah's existing Pixieset Client Gallery account delivers client galleries. This application does not build a client gallery system.
2. **Inquiry handling stays as built.** Each inquiry is emailed to the configured recipient and is not saved in the application. Rebekah views inquiries in the business mailbox.
3. **The published privacy policy is the rule.** Nothing in this feature may contradict the policy at `radiantimagesct.com/privacy` (last updated 2026-11-17).

**Status legend**:

- `[x]` Implemented in code on `001-radiant-images-website`. Status comes from reading the code on 2026-11-17; the test suites were not rerun for this document.
- `[ ]` Not implemented.
- `[ ] (partial)` Some of it exists. The note says what exists and what is missing.

A checked item means the code exists. It does not mean the open 001 acceptance tasks for it are closed (see [Context](#context-assumptions-and-dependencies)).

## Goal, value, and stakeholders

- **What capability or change is needed?** Complete Version 1 of the Radiant Images website around what 001 already delivers. Add a private page where a client can view their session details, testimonials, social links, a portfolio page with owner-managed categories, and the remaining inquiry fields and content-management capabilities. Client galleries continue to be delivered through Pixieset.
- **Why is it needed?** The PDF's primary goal is to market the business, collect inquiries, and privately deliver finished client galleries. 001 covers marketing and inquiries, and Pixieset covers gallery delivery. What is missing: a client has no way to view their own session information, and several public-site and content-management items in the PDF are not built.
- **Who is affected or who receives value?** Rebekah as owner and sole administrator. Prospective clients as public visitors. Booked clients and their families, who receive a private link. The configured inquiry recipient.
- **What observable outcome should improve?**
  - A client can open one private link and see their session details.
  - Visitors can browse the portfolio by category, read testimonials, and reach Rebekah's social profiles.
  - Rebekah can make every normal business update to the website without a code change.
  - Numerical conversion and adoption targets are **TBD**.

## Scope and boundaries

### In scope

**Public website (PDF §1)**

- [ ] (partial) Home page with a strong hero image, short introduction, service area, and a clear Book / Inquire action. Exists: introduction, **Book Now**, collection links, portfolio gallery. Missing: a hero photograph (the current image is decorative stationery artwork), a service-area statement, and owner editing of home copy.
- [ ] (partial) Portfolio page with separate categories such as Newborn, Family, and Maternity. Exists: the home gallery shows all images and each service page shows its tagged images. Missing: a dedicated Portfolio page with category selection.
- [x] Sessions / Services content explaining the experience and what is included: Maternity, Newborn, and Family pages, each with a description, "How It Works" steps, and package inclusions.
- [x] Pricing: a Pricing section on each service page, printable, downloadable as a PDF, with **Book Now**.
- [x] About page.
- [x] FAQ page, owner-editable. Final answers for what to expect, what to wear, payment timing, and deposits are content inputs.
- [x] Contact / Inquiry page with CAPTCHA.
- [ ] Social media links.
- [ ] Testimonials shown on the public site.
- [x] Responsive mobile layout: collapsed navigation, responsive image sizes, lazy-loaded gallery images.
- [ ] (partial) Basic SEO foundation. Exists: page titles, canonical addresses, sitemap, robots rules, prerendered public routes, a single shared description. Missing: Connecticut local-search wording, a distinct description per page, and structured business information.
- [x] Header with centered logo; Maternity, Newborn, Family on the left; About, Contact, FAQ on the right.
- [x] Scheduled promotion and alert banner beneath the header.
- [x] Moodboard palette, serif typography, and approved logo.

**Inquiry form (PDF §2)**

- [x] Name and email; phone optional unless the visitor prefers a call or text.
- [x] Session type.
- [ ] Due date for newborn and maternity inquiries.
- [ ] (partial) Preferred timeframe and preferred location. Exists: preferred day and owner-configured location. Missing: a timeframe that is broader than a single day.
- [ ] Names and ages of children when relevant.
- [x] How the visitor heard about the business, owner-configurable.
- [x] Open text for what the visitor is looking for (message and special requests).
- [x] Email each inquiry to the owner-configured recipient.
- [x] Rebekah can view each inquiry. It arrives in the business mailbox. By owner decision, inquiries are not saved in the application and Admin has no inquiry list.
- [x] Brief fields retained: preferred contact method, postal code, session length, number of people.

**Client galleries (PDF §3)**

- Delivered through Rebekah's existing Pixieset Client Gallery account, by owner decision. None of PDF §3 is built in this application. See [Out of scope](#out-of-scope).

**Client session details (requested with this feature)**

- [ ] A client can view their session details (for example a newborn session's type, date, and the owner's message) on a private link.
- [ ] Owner controls whether session details are shared and what client-facing message is shown. Owner-only notes are never shown.

**Image handling and performance (PDF §4)**

- [x] High-resolution files are kept in object storage, not on the web server (portfolio images).
- [x] Optimized web-size images and thumbnails are generated automatically (portfolio images: full, card, and thumbnail sizes).
- [x] Images are lazy-loaded (portfolio galleries).
- [x] Private assets are protected from casual public access: the public image route serves only the generated portfolio sizes, not originals. Client gallery assets are held and protected by Pixieset.
- [x] Portfolio images are generated at capped sizes to balance visual quality and load time. Measured results are part of the open 001 acceptance work.

**Admin dashboard (PDF §5)**

- [x] Secure admin login: Google sign-in, owner allow-list, 24-hour inactivity expiry, sign-out.
- Client gallery management (create, publish, archive, delete, bulk upload, cover image, ordering, password, download settings, favorites) is done in Pixieset, not in this Admin.
- [x] View incoming inquiries. They arrive in the business mailbox; Admin has no inquiry list, by owner decision.
- [ ] (partial) Edit website copy without touching code. Exists: About and the three service pages (introduction and "How It Works"). Missing: home copy, service area, social links, and page descriptions.
- [x] Change pricing and FAQs.
- [ ] Add and remove testimonials.
- [x] Upload, remove, and reorder public portfolio photos. One photo per upload, move up / move down ordering, 60-image cap.
- [ ] Add future portfolio categories and session types. They are currently fixed to Maternity, Newborn, Family, and General.
- [x] Banner scheduling.
- [x] Settings: inquiry recipient, sender address, public contact email, shoot locations, referral sources.
- [x] Email templates, master session checklist, and client questionnaire sections.
- [x] Client records with email history, checklist progress, and questionnaire status.

**Content management (PDF §7)**

- [ ] (partial) Rebekah can independently swap photos, edit wording, change pricing, add testimonials, update FAQs, manage galleries, and add session or portfolio categories. Exists: portfolio photos, About and service wording, pricing, FAQs. Missing: testimonials, categories, and home copy. Client galleries are managed in Pixieset.

### Out of scope

Excluded by owner decision on 2026-11-17:

- A client gallery system in this application. Pixieset provides the PDF §3 capabilities and the PDF §5 gallery controls: a private gallery per client or session, shareable link, optional password, title, cover image, welcome message, bulk upload, ordering, full-screen viewing, individual and full-gallery downloads, download settings, favorites, the owner's view of favorites, publish / unpublish / archive / expiry, and no search indexing. Whether the current Pixieset plan covers every item has not been verified.
- Saving inquiries in the application, and an inquiry list in Admin.
- Reading the business mailbox from the application.
- Any change that would make the published privacy policy inaccurate.

The PDF lists these as Version 2. They are not authorized by this document.

- Online scheduling and availability.
- Deposits and payments.
- Contracts and e-signatures.
- Automated emails and gallery-expiration reminders. Owner-initiated template emails already exist and stay.
- Preparation guides. Client questionnaires are also listed as Version 2 in the PDF but are already built in 001 and stay.
- Full client portal with session status and documents. Only the read-only session details view above is in scope. Client accounts and client sign-in are not.
- Print and product ordering.
- Mini-session booking pages.
- Gift cards and referral codes.
- Client wardrobe and outfit-planning tools.
- Additional CRM features.

Also out of scope: additional administrators or roles, and treating an inquiry or requested date as a confirmed booking.

### Existing behavior that must remain unchanged

- Public routes `/`, `/maternity`, `/newborn`, `/family`, `/about`, `/faq`, `/contact`, and the questionnaire link route.
- The published informational homepage and privacy policy at `radiantimagesct.com`. This feature does not change the policy.
- Inquiry rules: required fields, CAPTCHA before dispatch, server-side validation, the two-minute duplicate guard, honest delivery feedback, no automatic resend, and no saved inquiry content.
- Client photo delivery through Pixieset, separate from this application.
- Pricing: one published revision drives the web sections, print, and PDF.
- Banner rules: one active banner, start inclusive, end exclusive, owner timezone, no empty gap.
- Owner authentication and authorization on every admin page and operation.
- Client workflows: template emails, per-client checklist, single-use questionnaire links that expire after 30 days, immutable question snapshots, and token redaction in history.
- Portfolio upload validation, metadata removal, alternative-text requirement, and the 60-second publication window.
- Client deletion removes that client's records together; recovery-copy retention and the deletion ledger keep working.
- WCAG 2.2 AA and the 001 performance targets.

## Context, assumptions, and dependencies

- **Relevant existing behavior:**
  - 001 delivers the public site, pricing, portfolio, banners, settings, and the owner's client workflows. `todo.md` records 57 of 67 tasks complete.
  - Open 001 tasks are not re-scoped here and still gate launch: T001, T023, T025, T057, T058, T060, T061, T063, T066, T067. They cover provider budgets, acceptance evidence, recovery rehearsal, deployment workflows, manual accessibility and device checks, final content, and Google verification.
  - Client shoot type, session date, and notes exist only on the owner's client record. Clients cannot see them.
  - 001 chose the owner's Pixieset Client Gallery account for client photo delivery. The owner reconfirmed this on 2026-11-17, so the PDF's custom client gallery is not built.
  - 001 emails each inquiry and does not store its content; only a short-lived duplicate-check hash is kept. The owner reconfirmed this on 2026-11-17. Rebekah views inquiries in the business mailbox.
  - The published privacy policy states that inquiry contents are not saved as an inquiry record, that client records and questionnaire answers are private to authorized business access, that the application does not read inbox messages, and that Pixieset is used separately for client photo delivery. These statements bind this feature.
- **External actors or systems:** Public visitors; clients holding a private link; Rebekah; Cloudflare hosting, database, object storage, image transformation, and Turnstile; Google sign-in and Gmail; social media platforms as link targets; Pixieset for client photo delivery.
- **Assumptions:**
  - Rebekah remains the only administrator.
  - The service area is Connecticut, inferred from the PDF's search examples and the site's domain. Specific towns or regions are **TBD**.
  - Clients do not have accounts. Possession of the private link is the client's access to their session details.
  - A private client link belongs to one existing client record.
  - The hero photograph, testimonials, and social profile addresses will be supplied by Rebekah.
  - The Pixieset plan in use provides the gallery capabilities Rebekah needs from PDF §3. This has not been verified.
- **Compatibility or regulatory constraints:**
  - The published privacy policy governs. A capability that would contradict it is not built.
  - The policy says client records are private to authorized business access. The client session details page must stay consistent with that; see [Known unknowns](#known-unknowns-and-clarification-need).
  - The Google data-access review is in progress against the current privacy policy, and this feature leaves the policy unchanged.
  - Delivering photographs to a client through Pixieset does not grant permission to publish them in the public portfolio.
  - Browser and device coverage follow 001.

## Externally observable behavior

- **Actors:** Anonymous visitor; client with a private link; authenticated, authorized owner; identity provider; CAPTCHA service; email delivery service.
- **Trigger:** Public page navigation; inquiry submission; opening a private client link; owner sign-in; owner create, edit, reorder, share, unshare, or delete actions.
- **Preconditions:**
  - Public content is published.
  - Owner actions require an authorized owner session.
  - Session details are viewable only while the owner has shared them for that client.
- **Inputs:**
  - Visitor: the inquiry fields listed below.
  - Client: the private link.
  - Owner: session-details sharing and client-facing message, testimonials, social links, categories and session types, home copy, hero photograph, service area, and page descriptions.
- **Expected outputs:**
  - Public pages, including the Portfolio page, testimonials, and social links.
  - A client page showing that client's shared session details.
  - Inquiry email to the configured recipient and honest submission feedback.
- **State changes and side effects:**
  - A submitted inquiry is emailed. Its content is not saved in the application.
  - Sharing, unsharing, or editing session details changes what the client sees on the next load.
  - Category, testimonial, social link, and copy changes alter public pages within the publication window.
- **Postconditions:** Public pages reflect published owner changes. A client sees only their own session details. An accepted inquiry is not a confirmed booking. The published privacy policy is still accurate.

### Public site additions

- Home shows a hero photograph, a short introduction, the service area, and a Book / Inquire action that routes to Contact.
- A Portfolio page shows published portfolio images with a category choice. Categories are owner-managed and initially Maternity, Newborn, and Family.
- Testimonials appear on the public site in owner-defined order. Placement is **TBD**.
- Social media links appear on every public page. Placement is **Proposed** as the footer.
- Each public page has its own title and description. Home, Newborn, and Family wording names the service area.

### Inquiry form inputs

| Field | Status | Behavior |
| --- | --- | --- |
| First name, last name, email | Existing | Required |
| Phone number | Existing | Optional; required when the preferred contact method is call or text |
| Preferred contact method | Existing | Email, call, or text |
| Postal code | Existing | Optional |
| Session type | Existing | Required; choices come from the owner-managed session types |
| Due date | New | Shown for newborn and maternity inquiries; required or optional is **TBD** |
| Preferred timeframe | New | Replaces or supplements preferred day; format is **TBD** |
| Preferred location | Existing | Owner-configured choices |
| Names and ages of children | New | Shown when relevant; format and limits are **TBD** |
| Session length, number of people | Existing | Optional; 1–4 hours, 1–12 people |
| How they heard about the business | Existing | Owner-configured choices |
| Special requests, message | Existing | Optional free text |
| CAPTCHA, Submit | Existing | CAPTCHA required before dispatch |

Every field, including the new ones, is forwarded in the inquiry email and is not saved in the application.

### Client page: session details

- Each client has one private, unguessable link.
- While the owner has shared session details, the page shows the client's first name, session type, session date, and the owner's client-facing message. Additional fields such as time and location are **TBD**.
- The page shows only what the owner chose to share. It never shows owner-only notes, email history, checklist progress, questionnaire answers, or another client's information.
- The page does not host photographs. Finished galleries are delivered through Pixieset. Whether the page links to the client's Pixieset gallery is **TBD**.
- When session details are not shared, or the link is unknown, the page shows a neutral "not available" message that reveals nothing about the client.

### Owner administration additions

- **Session details:** share or unshare a client's session details, edit the client-facing message, and obtain the private link.
- **Testimonials:** add, edit, remove, and reorder.
- **Categories and session types:** add, rename, reorder, and remove. Each session type's effect on service pages, pricing, and navigation is **TBD**.
- **Site copy:** edit home copy, service area, social links, and page descriptions.
- **Not added:** an inquiry list and client gallery controls. Inquiries are read in the business mailbox and galleries are managed in Pixieset.

## Rules and invariants

- **Business rules:**
  - Client photo delivery is through Pixieset. This application publishes only the public portfolio.
  - Each inquiry is emailed to the configured recipient and is not saved as an inquiry record. Rebekah reads inquiries in the business mailbox.
  - Session details are visible to a client only while the owner has shared them.
  - Portfolio categories and session types are owner-managed; none is hard-coded as the only allowed set.
  - Social links are plain links. No embedded social widgets, advertising trackers, or analytics scripts are added. **Proposed.**
  - **Book Now** and other inquiry actions route to Contact.
  - Existing 001 rules for pricing, banners, inquiries, and client workflows continue to apply.
- **Conditions that must always hold:**
  - The published privacy policy stays accurate. A change that would contradict it is not released.
  - Knowing a private link gives access to that client's shared session details only.
  - Knowing the admin URL grants nothing; every admin page and operation requires an authorized owner.
  - Private client pages are excluded from search indexing and from the sitemap.
  - Owner-only client notes, email history, checklist progress, and questionnaire answers never appear on a client page.
  - The application never reads the business mailbox.
  - A failed owner save never partially publishes.
  - CAPTCHA verification precedes inquiry dispatch.
- **Prohibited behavior:**
  - Saving inquiry content, including due dates and children's names and ages, in the database, logs, backups, or test artifacts.
  - Storing or serving client gallery photographs in this application.
  - Revealing whether a client exists, or any client detail, on an unshared or unknown private link.
  - Exposing private links in logs, email history, or test artifacts.
  - Reporting a booking as confirmed, or reporting email delivery as successful when it is not known.
  - Automatically resending an inquiry or client email.

## Scenarios: happy, alternate, and edge cases

### Happy path

1. A visitor finds the site, sees the hero photograph and service area, and opens the Portfolio page.
2. The visitor chooses the Newborn category, opens the Newborn page, reads "How It Works", and reviews pricing.
3. The visitor selects **Book Now**, enters their details, due date, preferred timeframe, and message, completes CAPTCHA, and submits.
4. The inquiry arrives in the business mailbox, where Rebekah reads it.
5. Rebekah creates a client record from the email, shares the session details with a message, and sends the client the private link.
6. The client opens the link and sees their newborn session type, date, and Rebekah's message.
7. After the session, Rebekah delivers the finished gallery through Pixieset.

### Alternate paths

- Rebekah changes the session date or message; the client sees the update on the next load of the same link.
- Rebekah stops sharing session details; the client sees the "not available" message.
- A visitor goes directly to Contact without viewing the portfolio.
- A visitor inquires about a family session; due date is not shown and children's names and ages are offered.
- Rebekah adds a new portfolio category and session type; visitors see it on the Portfolio page and in the inquiry form.
- Rebekah adds a testimonial and a social link; both appear publicly.

### Edge and boundary cases

- A client record has no session date; the page omits the date. **Proposed.**
- The client-facing message is empty or at its maximum length. The maximum is **TBD**.
- A client opens the link after their client record was deleted.
- Someone alters the address of a private link.
- Rebekah edits session details while the client has the page open.
- A portfolio category has zero images.
- The owner removes a category or session type that images, pricing, or clients still use.
- A due date is in the past or implausibly far in the future.
- There are zero testimonials or zero social links; the area is omitted without an empty gap.

## Error and recovery behavior

The behaviors below extend the 001 failure contract. Items marked **Proposed** need confirmation.

- **Invalid input:**
  - Inquiry: field-level errors, entered values preserved, and no dispatch.
  - Owner forms: invalid values are rejected and the previously saved state stays in effect.
- **Unauthorized or prohibited action:**
  - Unauthenticated owner requests go to sign-in; authenticated non-owners are denied.
  - A request for an unknown, unshared, or deleted client link gets the neutral "not available" page. Repeated requests are rate limited.
- **Dependency failure:**
  - Email failure for an inquiry: the 001 feedback rules apply. Because inquiry content is not saved, the visitor's open form is the only copy until delivery is confirmed.
  - Identity provider or CAPTCHA outage: verification is never bypassed.
  - A failed load of the client page shows a retryable error and no partial client information.
- **Duplicate or repeated request:**
  - Repeated share or unshare requests produce the same end state.
  - The inquiry duplicate guard is unchanged.
- **State after failure:** A failed owner save leaves the previously published state intact. A failed share or unshare leaves the previous sharing state in effect.
- **Recovery or retry expectations:** The owner can retry a failed save with the draft preserved. A client can reload the page. No automatic email resend.

## Quality attributes and constraints

- **Performance:**
  - 001 targets continue: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1, and public routes usable within 3 seconds on the Mobile Acceptance Profile.
  - The Portfolio page and the client page meet the same 3-second budget as other public routes. **Proposed.**
- **Security and privacy:**
  - The published privacy policy governs every new capability.
  - Private links are unguessable and are not exposed in logs, email history, or test artifacts.
  - Private pages send no-index, no-referrer, and no-store instructions; this exclusion is not relied on for access control.
  - Requests to private links are rate limited.
  - Inquiry content, including the new fields, is forwarded by email and is not saved.
  - Deleting a client removes their shared session details and closes their private link, and the deletion is honored after a restore.
  - No new third-party scripts are added to public or private pages.
- **Reliability and availability:** Recovery copies and restore rehearsal extend to the new records (shared session details, testimonials, categories, site copy) under the existing retention rules. Availability targets are **TBD**.
- **Usability or accessibility:**
  - WCAG 2.2 AA applies to the Portfolio page, the client page, and new admin screens.
  - Rebekah can share session details and add a testimonial without assistance; the time target is **TBD**.
- **Compatibility and interoperability:** Same browser and device coverage as 001. Pixieset remains a separate system; no data is exchanged with it.
- **Auditability and observability:** Record owner changes to session-details sharing, testimonials, categories, and site copy. Logs contain no inquiry bodies, client details, or private links.
- **Other measurable constraints:** Client-facing message length, testimonial length, number of testimonials, number of categories, and number of social links are **TBD**. The 001 portfolio limits (10 MiB, 40 megapixels, 60 images) are unchanged.

## Examples and representative data

All people and values are fictional.

- **Representative inputs and outputs:**

  | Item | Example |
  | --- | --- |
  | Inquiry: name, email | Avery Morgan, avery.morgan@example.com |
  | Inquiry: session type | Newborn |
  | Inquiry: due date | 2027-03-02 |
  | Inquiry: preferred timeframe | Mid-March 2027 |
  | Inquiry: preferred location | An owner-configured location |
  | Inquiry: children | Not applicable |
  | Inquiry: referral source | Word of mouth |
  | Client record: session type, date | Newborn, 2027-03-14 |
  | Client-facing session message | "We'll meet at 10 a.m. Keep the room warm and feed the baby just before I arrive." |
  | Testimonial | "Rebekah made our first week feel calm." — A. Morgan |
  | Output: inquiry | An email in the business mailbox with every submitted field; nothing saved in the application |
  | Output: client page | "Hello Avery", Newborn, 14 March 2027, session message |
  | Output: client page when unshared | "This page is not available." |

- **Given/When/Then scenarios:**
  - Given Rebekah has shared session details for a newborn client, when the client opens their private link, then they see the session type, date, and Rebekah's message and none of her private notes.
  - Given an inquiry was accepted for delivery, when Rebekah opens the business mailbox, then the inquiry email is there with its submitted details.
  - Given portfolio images in three categories, when a visitor chooses Newborn on the Portfolio page, then only newborn images are shown.
- **Boundary examples:**
  - A client holding the Morgan link cannot open any other client's page by altering the address.
  - A client record with no session date produces a page without a date line.
  - A maternity inquiry shows the due-date field; a family inquiry does not.
  - With zero testimonials, the testimonial area is absent.

## Acceptance Criteria

Checked criteria are implemented in code on 001. Unchecked criteria are the work for 002.

**Public site**

- [x] **AC-01** Given the desktop header is displayed, when a visitor inspects navigation, then the logo is centered with Maternity, Newborn, and Family to its left and About, Contact, and FAQ to its right, and each link reaches its destination.
- [x] **AC-02** Given service content is published, when a visitor opens Maternity, Newborn, or Family, then the page describes that service and includes a "How It Works" section.
- [x] **AC-03** Given pricing is published, when a visitor opens a service page, then its Pricing section shows that session type's packages with Print, Download PDF, and **Book Now**.
- [x] **AC-04** Given pricing is published, when a visitor prints or downloads the PDF, then the output covers all session types and matches the published web pricing.
- [x] **AC-05** Given a visitor can see **Book Now**, when they select it, then the Contact page opens.
- [x] **AC-06** Given FAQ content is published, when a visitor opens FAQ, then the published questions and answers are shown.
- [x] **AC-07** Given a banner's window is active, when a visitor loads a public page, then the banner appears beneath the header, and no gap appears when none is active.
- [x] **AC-08** Given a narrow viewport, when a visitor loads a public page, then navigation collapses to a menu and galleries reflow without horizontal scrolling.
- [ ] **AC-09** Given home content is published, when a visitor opens Home, then a hero photograph, a short introduction, the service area, and a Book / Inquire action are visible.
- [ ] **AC-10** Given portfolio images exist in several categories, when a visitor opens the Portfolio page and chooses a category, then only that category's images are shown.
- [ ] **AC-11** Given testimonials are published, when a visitor opens the page that hosts them, then they appear in the owner's order, and the area is omitted when there are none.
- [ ] **AC-12** Given social links are configured, when a visitor loads any public page, then each link is present and opens the configured profile.
- [ ] **AC-13** Given public pages are published, when their metadata is inspected, then each has a distinct title and description, a canonical address, and a sitemap entry, and Home, Newborn, and Family wording names the service area.

**Inquiry**

- [x] **AC-14** Given a visitor opens Contact, when the form renders, then name, email, phone, contact method, postal code, session type, preferred day, session length, number of people, location, referral source, special requests, message, CAPTCHA, and Submit are present.
- [x] **AC-15** Given a valid submission that passes CAPTCHA, when email dispatch is accepted, then the inquiry is emailed to the configured recipient and the visitor sees feedback that is not a booking confirmation.
- [x] **AC-16** Given a visitor has not passed CAPTCHA or has invalid required fields, when they submit, then nothing is dispatched, errors are shown, and entered values are preserved.
- [ ] **AC-17** Given a visitor selects Newborn or Maternity, when the form updates, then a due-date field is shown, it is hidden for other session types, and its value is included in the inquiry email.
- [ ] **AC-18** Given a visitor opens Contact, when the form renders, then preferred timeframe and names and ages of children fields are available as specified, and their values are included in the inquiry email.
- [x] **AC-19** Given an inquiry was accepted for delivery, when Rebekah opens the business mailbox for the configured recipient, then the inquiry email is there with the submitted details.
- [x] **AC-20** Given any inquiry outcome, when the application's stored data is inspected, then no inquiry content is saved; only the short-lived duplicate-check hash exists. This must still hold after the new fields are added.

**Client page**

- [ ] **AC-21** Given Rebekah has shared session details, when the client opens their private link, then the client's first name, session type, session date, and client-facing message are shown and no owner-only information is shown.
- [ ] **AC-22** Given Rebekah changes the session date or client-facing message, when the client reloads the link, then the updated details are shown.
- [ ] **AC-23** Given session details are not shared, the link is unknown, or the client record was deleted, when anyone opens the link, then a neutral "not available" page is shown that reveals no client information.
- [ ] **AC-24** Given a client holds one private link, when they alter the address, then no other client's page or details are returned.
- [ ] **AC-25** Given a private client page, when its response and the sitemap are inspected, then it carries no-index instructions and is absent from the sitemap.
- [ ] **AC-26** Given a phone-sized viewport, when the client opens the page, then the details are readable without horizontal scrolling and the page meets the agreed load budget.

**Owner administration**

- [x] **AC-27** Given an unauthenticated visitor or an authenticated non-owner knows the admin URL, when they request an admin page or owner operation, then access is denied.
- [x] **AC-28** Given Rebekah is signed in, when she opens Admin, then Pages and FAQ, Pricing, Gallery, Banners, Settings, Email templates, Master checklist, Questionnaire questions, and Clients are available.
- [x] **AC-29** Given Rebekah is signed in, when she uploads, retags, reorders, or removes a portfolio photo, then public galleries reflect the change within 60 seconds.
- [x] **AC-30** Given Rebekah is signed in, when she edits pricing, FAQ entries, About copy, or service page copy, then the public pages reflect the saved change.
- [x] **AC-31** Given Rebekah is signed in, when she changes the recipient, locations, or referral sources, then later inquiries and new contact forms use the saved values.
- [x] **AC-32** Given a client record exists, when Rebekah sends a template email, updates the checklist, or sends a questionnaire, then the action is recorded on that client and the questionnaire link works once.
- [ ] **AC-33** Given a client record exists, when Rebekah shares session details and edits the client-facing message, then a private link is available, the client page shows the details, and unsharing hides them.
- [ ] **AC-34** Given Rebekah is signed in, when she adds, edits, reorders, or removes a testimonial, then the public site reflects the change.
- [ ] **AC-35** Given Rebekah is signed in, when she adds a portfolio category or session type, then it is available for tagging images, on the Portfolio page, and in the inquiry form.
- [ ] **AC-36** Given Rebekah is signed in, when she edits home copy, service area, social links, or page descriptions, then the public site reflects the change without a code change.
- [ ] **AC-37** Given any new owner save fails, when the failure occurs, then the previously published state is unchanged and an actionable error is shown.
- [ ] **AC-38** Given a client with shared session details, when Rebekah deletes the client, then the private link shows the "not available" page and the shared details are removed.

**Quality**

- [ ] **AC-39** Given the Portfolio page, the client page, and new admin screens, when they are checked against WCAG 2.2 AA with keyboard and a screen reader, then no blocking failures remain.
- [ ] **AC-40** Given the published privacy policy, when this feature is complete, then the policy text is unchanged and every statement in it is still accurate.

## Known unknowns and clarification need

**Decided by the owner on 2026-11-17**

1. **Client photo delivery.** Stays with Pixieset. The PDF's custom client gallery is not built.
2. **Inquiry storage.** Stays as built: emailed, not saved. Rebekah views inquiries in the business mailbox.
3. **Privacy policy.** The published policy is the rule and is not changed by this feature.

**Remaining conflicts between sources and the resolution used here**

4. **Client view of session details.** The PDF defers the "full client portal with session status and documents" to Version 2, and the privacy policy says client records are private to authorized business access. This document includes a read-only page because it was explicitly requested, and reads the policy as allowing Rebekah to share selected details with the client they belong to. Confirm that reading, or drop the page.
5. **Viewing inquiries.** The PDF lists "view incoming inquiries" under the admin dashboard. Under decisions 2 and 3 they are viewed in the mailbox, and the application may not read the mailbox. Decide whether Admin should carry a plain link to the mailbox.
6. **Navigation.** The brief fixes six header links. The PDF adds a Portfolio page. Decide where Portfolio appears: in the header, on Home only, or in the footer.
7. **Hero image.** The brief and 001 use decorative stationery artwork on Home. The PDF asks for a strong hero image. This document assumes a photograph replaces or joins the artwork; confirm.
8. **Session types.** The MVP spec fixes three session types. The PDF requires owner-added types. Decide whether a new type gets its own service page, pricing section, and header link.
9. **Inquiry fields.** The PDF's list is shorter than the brief's. This document keeps the brief's fields and adds the PDF's. Confirm whether postal code, session length, number of people, and contact method stay.
10. **Client questionnaires.** Listed as Version 2 in the PDF but already built. This document keeps them.

**Open decisions**

11. **Pixieset coverage.** Does the current plan provide every PDF §3 item Rebekah needs: password, download on/off, favorites, expiry, and no search indexing?
12. **Pixieset link.** How does the client receive their Pixieset gallery link, and should the session details page link to it?
13. **Session details content.** Which fields are shown: time, location, preparation notes? Is the first name enough, or the family name?
14. **Private link handling.** Can a link be regenerated, revoked, or expired? Is it sent through an email template, and does email history redact it like questionnaire links?
15. **New inquiry fields.** Required or optional, formats, and limits for due date, preferred timeframe, and children's names and ages.
16. **Testimonials.** Fields (quote, name, session type, photo), placement, length limits, and client consent.
17. **Social links.** Which platforms, and where they appear.
18. **Service area and SEO.** Exact towns or regions, and approved wording for local search.
19. **Home and site copy.** Which home elements are owner-editable, and who selects the hero photograph.
20. **Removing categories or session types in use.** Block removal, reassign, or hide.
21. **Carried from 001.** Final content and fees, approved photographs and permissions, Google review outcome, manual accessibility and device checks, and provider budget verification remain open.
