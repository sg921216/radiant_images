# Feature Specification: Radiant Images V1

**Feature Branch**: `002-radiant-images-v1-intent`

**Created**: 2026-11-17

**Status**: Draft for planning

**Input**: [V1 intent and source requirements](../../intent/002-radiant-images-v1-intent.md), extending the [001 website specification](../001-radiant-images-website/spec.md).

**Owner clarification, 2026-11-17.** “Only the intended client may read it. The client must verify their identity after opening the link.” This supersedes the intent’s assumption that possession of the link grants access. Rebekah controls what she shares. The client can read only their own session summary. The published privacy policy continues to govern, with the single amendment in QR-006. [Privacy policy](https://radiantimagesct.com/privacy)

## Clarifications

### Session 2026-11-18

- Q: Who can start identity verification for a shared session link? → A: The client. Anyone who opens an active link can request a one-time verification. It is sent to the individual email address bound to that client record, which is never displayed. The privacy policy is amended to describe these client-requested messages.
- Q: How long does verification last? → A: A one-time verification works once within 15 minutes. A verified browser is remembered for 30 days.
- Q: What does a recovery restore do to session sharing? → A: A restore closes all session sharing. Client-facing messages are kept. Rebekah shares again and sends new links, and clients verify again.
- Q: Where does the hero photograph come from? → A: Rebekah picks one of the published portfolio photos. Home shows the existing decorative artwork when none is picked. The hero cannot be removed from the portfolio until another is chosen, and it is not repeated in the Home gallery.
- Q: What does renaming Maternity, Newborn or Family change? → A: The new name appears in the Portfolio filter, the inquiry form, photo tagging and client records. The header link text, service page heading and page address stay as they are.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Read my shared session details (Priority: P1)

A booked client wants to check the session date and Rebekah’s message on their phone. Rebekah opens that client’s record, prepares the summary, enables sharing and sends the private link. The client opens it, verifies their identity and reads the details.

**Why this priority**: This is the missing handoff for booked clients. Sending the address to the wrong person must never disclose family information.

**Independent Test**: Use two fictional clients with different identities. Share one summary, open the same link as each person, then edit, unshare and delete the shared session’s client record. Check what each person can read after every change.

**Acceptance Scenarios**:

1. **Given** a new client record, **when** Rebekah prepares a message, **then** the summary stays private until she explicitly shares it. Only the authorized owner can share, obtain the link or unshare.
2. **Given** an active link opened in a fresh browser, **when** someone opens it, **then** they see no identifying information or session details before verification. They can request a verification themselves. It is sent to the individual email address bound to that record, and the page never displays that address. A client who verifies the identity associated with that record can read their first name, session type, recorded date and Rebekah’s client-facing message.
3. **Given** a forwarded link, **when** another person verifies their own identity, supplies the client’s name or email, or uses their valid access to a different session, **then** they receive no client information. They cannot use the result, or the response to a verification request, to determine who the link belongs to. A failed, expired or interrupted verification can be retried by requesting a new one from the same link, without contacting Rebekah.
4. **Given** a verified client is viewing their summary, **when** Rebekah changes the date or message, **then** the next load shows the saved change. Unsharing ends access on the next request, including in an already verified browser. Repeating Share or Unshare has the same effect as doing it once. Sharing again after revocation produces a new link. The old link remains unavailable.
5. **Given** a deleted client, an unshared summary or an unknown or altered link, **when** anyone opens it, **then** they get the same neutral unavailability message. Restoring a recovery copy closes every shared summary until Rebekah shares it again, so it cannot reopen access for a deleted client or through a revoked link.

### User Story 2 - Send an inquiry with enough detail for a reply (Priority: P1)

A prospective client can describe a flexible timeframe, a due date for a newborn or maternity session, and children taking part. Rebekah receives the details in the business mailbox and replies personally.

**Why this priority**: A visitor who knows only the month they want should still be able to inquire. Rebekah needs the family’s context to give a useful reply.

**Independent Test**: Start directly on Contact, send newborn and family inquiries with fictional details, and compare the form, visitor feedback and received messages. Repeat with an invalid date, failed verification and an uncertain delivery outcome.

**Acceptance Scenarios**:

1. **Given** a maternity or newborn inquiry, **when** the visitor enters a due date and “mid-March” as the timeframe, **then** both reach the configured recipient along with the other submitted fields. The visitor can leave the preferred day blank.
2. **Given** a visitor changes from Newborn to Family, **when** they submit details for participating children, **then** the email includes those details and excludes the previous due date. An inquiry is also accepted when all three new optional fields are blank.
3. **Given** an invalid field, expired anti-abuse challenge or a session type removed since the form opened, **when** the visitor submits, **then** the form identifies what to correct, preserves the other valid entries and sends nothing.
4. **Given** a submission, **when** the mail service accepts, rejects or cannot confirm dispatch, **then** the visitor sees the corresponding outcome. Repeated clicks do not send a second copy. Rebekah confirms actual receipt in the mailbox. An inquiry creates neither a booking nor an application inquiry record.

### User Story 3 - Explore local photography and choose a service (Priority: P2)

A prospective client can see where Rebekah works, browse relevant photographs, read what clients have said and reach the service, pricing and inquiry pages.

**Why this priority**: Visitors can judge the photographer’s work and service area before contacting the business.

**Independent Test**: Start on the application Home page on a phone. Find the service area, open Portfolio, filter to Newborn, review Newborn pricing and follow Book Now to Contact. Repeat with an empty category and with testimonials and social profiles removed.

**Acceptance Scenarios**:

1. **Given** published home content, **when** a visitor opens Home, **then** they see an approved hero photograph, a short introduction, the service area and a Book / Inquire action to Contact. They can reach Portfolio directly from Home.
2. **Given** published images in several categories, **when** a visitor opens Portfolio, selects a category and returns to all photos, **then** they see only the selected category followed by the full published collection in owner-defined order. An empty category identifies that it has no photos and offers a way to see the others.
3. **Given** testimonials and social profiles, **when** a visitor opens Home, **then** approved quotes appear in the owner’s order. Every public marketing page links to the configured social profiles. Removing the last item removes its section and its spacing.
4. **Given** published marketing pages, **when** a visitor or search service reads them, **then** each has its own title, description, canonical address and sitemap entry. Home, Newborn and Family identify the approved Connecticut service area. Published business information for search agrees with the visible content.

### User Story 4 - Make routine updates without developer help (Priority: P2)

Rebekah can replace the hero photo, update copy, publish testimonials and social profiles, and add categories or session types as the business grows.

**Why this priority**: Rebekah can keep what visitors see and what they can inquire about accurate between software releases.

**Independent Test**: As Rebekah, add a new session type, tag a published photo with it, update Home and publish two testimonials. Check the results as a visitor. Repeat a save with invalid content and attempt to remove an in-use category.

**Acceptance Scenarios**:

1. **Given** an authorized owner session, **when** Rebekah changes the hero, introduction, service area, social links or marketing page descriptions, **then** the saved content appears on the affected pages within 60 seconds.
2. **Given** permission to publish a client’s quote and attribution, **when** Rebekah adds, edits, reorders or removes testimonials, **then** Home reflects each successful save within 60 seconds.
3. **Given** a new session type, **when** Rebekah adds it for inquiries and portfolio use, **then** it is available in the contact form, photo tagging and Portfolio filters in the saved order. Renaming it keeps its existing photo and client associations. Renaming Maternity, Newborn or Family leaves its header link, service page heading and page address unchanged. A portfolio-only category can be used for photographs without offering a bookable service.
4. **Given** a category or type used by a photo, price, service page or client, **when** Rebekah tries to remove it, **then** Admin identifies the dependency and keeps the existing content intact. An unused entry can be removed.
5. **Given** a failed save, **when** Rebekah returns to the editor, **then** the previous publication or sharing state is intact, the draft is available for an explicit retry and the error explains the next step. Signed-out, expired and non-owner sessions cannot apply changes.

### Edge Cases

- A missing session date or an empty client-facing message omits that line. Owner-only notes never fill a blank. A summary load failure offers retry and displays no partial details. Changing the recipient identity closes existing access. Rebekah must share again and the new recipient must verify before viewing.
- Someone holding a forwarded link can request verifications but cannot read them. Request limits cap how many messages reach the intended client, and reaching a limit discloses nothing.
- A one-time verification used a second time, or more than 15 minutes after it was requested, is refused in the same way as a wrong one. A browser verified more than 30 days ago returns to the verification step and shows no details.
- An already-born baby can have a past due date. Reject impossible calendar dates and due dates beyond the existing 18-month inquiry horizon. The existing preferred-day rule still starts at today in the owner’s timezone.
- Families can give children’s first names and ages in years or months. Visitors can omit this information. Values hidden by a change in session type or participation must be excluded from the email.
- With zero public photos, Portfolio still opens and explains the empty collection. One photo remains usable. An image load failure preserves navigation and the rest of the gallery. Legacy General photos remain available in the all-photos view. The photo selected as the hero cannot be removed from the portfolio until Rebekah selects another.
- Reject a blank or duplicate category name, an invalid social profile address, or text over its stated limit with a field-specific error. Retrying a failed save must not duplicate an entry.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Rebekah alone can enable or revoke sharing on one existing client record, edit a separate client-facing message and copy its unique, unguessable link for manual delivery. Sharing starts off. Re-sharing after revocation issues a fresh link and the old one stays closed.
- **FR-002**: Opening a private link must require identity verification before the first disclosure. Both active owner sharing and proof of the identity bound to that specific client record are required on access. A valid link, a typed email address or successful verification as a different person is insufficient. The person who opens an active link starts verification themselves. The application sends a one-time verification to the individual email address bound to that client record and never displays that address. Verifying on another device, or after an earlier verification ends, needs no action from Rebekah. A one-time verification works once and expires 15 minutes after it is requested. A successful verification is remembered in that browser, for that link only, for 30 days. After that the client verifies again. V1 requires no client account.
- **FR-003**: A verified client can read only their first name, session type, session date when present and the owner’s client-facing message. The summary is read-only. It excludes contact details, private notes, questionnaire answers, email history, checklist progress, documents and photographs. Edits take effect on the next load.
- **FR-004**: Revoked, unknown, altered and deleted links must conceal whether a client exists. Limit repeated link requests, verification requests and verification attempts. A verification request must not reveal the destination address or whether the requester is the intended client. Failed verification or a verification service outage must keep details private and permit a later retry.
- **FR-005**: Contact must retain the 001 fields and rules. First name, last name, email, contact preference and current session type are required. Call or text also requires a phone number. Postal code, preferred day, location, referral source, session length (1–4 hours), party size (1–12), special requests and message remain available.
- **FR-006**: Add an optional calendar due date for Newborn and Maternity only, an optional free-text timeframe for every type and optional first names and ages when children will participate. Offer children’s details for Family and let visitors indicate children are participating in another type. Keep the exact day and timeframe independently optional. Limit each new free-text inquiry field to the existing 2,000-character limit.
- **FR-007**: Validate every submission and verify the anti-abuse challenge before forwarding all applicable submitted business fields to the configured recipient. Preserve the two-minute duplicate guard. Permit explicit retry on definite failure. For uncertain dispatch, retain input in the open form and instruct the visitor to check with the owner before a new submission. Never automatically resend.
- **FR-008**: Rebekah reads inquiries in the business mailbox and may separately create a client record. Inquiry content must be absent from application storage, backups, logs and test artifacts. Only the existing short-lived duplicate-check fingerprint and sanitized operational outcomes may be retained. The application has no inbox access or inquiry list.
- **FR-009**: On the application Home page, publish a hero photograph that Rebekah selects from the published portfolio photos, an editable introduction and service area, a direct link to Portfolio and a Book / Inquire action to Contact. Show the existing decorative artwork while no hero is selected. Do not repeat the hero in the Home gallery. Keep the existing six header links in their established positions.
- **FR-010**: Portfolio must offer all published photos and a filter for each published portfolio category. Start with Maternity, Newborn and Family. Retain 001 photo order, General tags, home gallery and service-specific galleries. Never include private or unpublished photos in results.
- **FR-011**: Rebekah can add, rename, reorder and remove portfolio categories and inquiry session types, including a type used for both purposes. Reflect these choices in tagging, filtering, client shoot-type selection and inquiry choices as applicable. Preserve existing associations and reject removal while references remain. Adding a type alone creates no new service page, pricing package or header link. Renaming Maternity, Newborn or Family changes its name in tagging, filtering, client shoot-type selection and inquiry choices only. Its header link text, service page heading and page address stay as they are, and it stays linked to its service page and pricing.
- **FR-012**: Rebekah can add, edit, reorder and remove testimonials consisting of a client-approved quotation and display attribution. Publish them on Home. She can manage labeled social profile links shown in the footer of every public marketing page. Omit empty sections. Use ordinary outbound links with no embedded social widgets.
- **FR-013**: Rebekah can change the hero photograph, home wording, service area, social links and individual marketing page descriptions in Admin. Publish distinct titles and descriptions, canonical addresses, sitemap entries and structured business information that reflects approved public content. Use local wording on Home, Newborn and Family.
- **FR-014**: A successful public content change must appear within 60 seconds. A failed owner change must preserve the previous complete state, explain the error and retain the draft for retry within an authorized session. Record the owner action and outcome without private text, contact details or link secrets.

### Key Entities

- **Client and shared session summary**: One existing client with a verified identity, an owner-controlled sharing state, one active link at most and the client-facing fields in FR-003. A verification for one client grants no rights over another record.
- **Inquiry**: A transient request containing contact and session preferences, including the three new optional fields. The business mailbox holds the delivered message.
- **Portfolio category, session type and photograph**: Owner-managed labels determine which public photos visitors can filter and which sessions they can inquire about. An existing photo retains its tag, order, descriptive alternative and permission status.
- **Testimonial and social profile**: A permitted quotation with public attribution and display order, or a labeled destination chosen by Rebekah.
- **Marketing page content**: The hero photograph, which is one of the published portfolio photos, the introduction, approved service area and page descriptions that the owner publishes for visitors and search services.

### Quality Requirements *(mandatory)*

- **QR-001**: Meet WCAG 2.2 AA across affected public, private and owner journeys, including verification, keyboard access, visible focus, form errors, meaningful photo alternatives and screen-reader announcements. Check at 320, 768 and 1280 pixels without horizontal scrolling. Use automated checks plus keyboard and representative screen-reader review.
- **QR-002**: Apply the 001 Mobile Acceptance Profile to the populated Portfolio and the verified session page. Each must show its primary content and operable controls within 3 seconds as the median of five cold visits. Keep the public-page targets of LCP ≤2.5 s, INP ≤200 ms and CLS ≤0.1 at the 75th percentile for mobile and desktop separately when field evidence is sufficient. [001 measurement conditions](../001-radiant-images-website/plan.md#mobile-acceptance-profile-sc-004)
- **QR-003**: Private pages must request no indexing, no referrer disclosure and no storage of the response. Exclude them from sitemaps. Enforce authorization independently of those instructions. Exclude raw private links and verification secrets from logs, email history and test evidence. Add no third-party scripts to public or private pages.
- **QR-004**: Enforce owner access on every admin page and operation, including the 001 inactivity expiry. Record sanitized failures of verification, email delivery, sharing and publication. Protect originals and recovery copies, remove location and unnecessary camera metadata from public photos, and require publication permission including guardian permission where applicable. Retain the 10 MiB, 40-megapixel and 60-photo portfolio limits.
- **QR-005**: Extend the 001 recovery and deletion rules to shared details and new content. Deleting a client removes all associated live details and ends access immediately. Restore must honor subsequent deletions before access resumes. A restore keeps client-facing messages and closes all session sharing. Every earlier link and remembered verification stops working, and Rebekah shares again with a new link. Retain the 28-day restore cutoff and the operational targets of 30 days for copy removal and 31 days for deletion receipts, including the existing safeguards for provider delays.
- **QR-006**: Preserve the existing public and questionnaire routes, service descriptions and How It Works content, pricing from one published revision across web, print and PDF, and the owner-timezone banner window (start inclusive, end exclusive). Preserve owner-initiated client emails, checklists and single-use, 30-day questionnaire invitations with immutable questions and redacted history. Keep the standalone informational homepage as it is. Change the published policy only to state that the business email connection also sends verification messages a client requests for their own shared session link. Publish that amendment, with owner approval, no later than the release that enables client verification.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a two-client acceptance exercise, only the intended verified client can read each shared summary. Across unverified, wrong-client, forwarded-to-another-person, revoked, deleted and post-restore cases, zero private fields are disclosed. Every successful edit appears on the authorized client’s next load.
- **SC-002**: Each accepted test inquiry includes all applicable submitted fields, with zero hidden-field disclosures or saved inquiry bodies. Preserve the 001 mailbox target of 100% receipt within 5 minutes across at least 10 predeclared valid live-mailbox checks. Assess rejected and uncertain sends separately.
- **SC-003**: From Home, a visitor can reach Portfolio in one action, find the approved service area, select a category and continue to the corresponding existing service and its inquiry action. Every displayed photo matches the active filter. Preserve the 001 goal of unassisted first-submit success for at least 90% of a predeclared cohort of at least 10 first-time visitors.
- **SC-004**: In an unassisted walkthrough, Rebekah can share and revoke one summary, publish and reorder two testimonials, update the hero and service area, change a social profile and page description, and add a session type usable for both photos and inquiries. Every successful public edit is visible within 60 seconds. Every deliberately failed save preserves the last publication.
- **SC-005**: Both added pages meet the 3-second mobile target under QR-002. All affected journeys can be completed with a keyboard and a representative screen reader, with zero unresolved WCAG 2.2 AA failures at acceptance.
- **SC-006**: Every published marketing page has distinct search metadata, a canonical address, a sitemap entry and all configured social profiles. Zero private pages appear in the sitemap. The published privacy text, including the QR-006 amendment, accurately describes the delivered practices at release.

## Assumptions

- **Verification and delivery.** Assume Rebekah can identify the intended recipient using an individual email address already on file. A known shared address cannot distinguish two people. In that case, sharing waits until Rebekah designates an identity unique to the recipient. The client requests each verification from the opened link, and it is delivered to that address. Planning will select the form of the one-time proof. Rebekah sends the session link herself, and it stays valid until she revokes it, changes the recipient or deletes the record, or until a recovery restore closes sharing. She can include time, location or preparation instructions in the client-facing message.
- **Editorial defaults.** Use Home for testimonials and the Portfolio entry, and the marketing footer for social links. The hero photograph takes the lead position on the application Home page. Rebekah supplies approved photos, quotations and attributions, social destinations, Connecticut service-area wording and any towns named. The app does not infer towns or publish sample endorsements.
- **Form and category defaults.** The three new inquiry fields are optional. The broader timeframe supplements the existing day. A new category can be portfolio-only and a new type can also be offered for inquiries. The three established service pages and their pricing stay linked to their existing types. Block removal of entries in use. These defaults resolve open presentation and content choices in the intent.
- **External responsibilities.** Pixieset delivers client photos separately, including any gallery passwords, downloads and favorites. Availability of individual features on Rebekah’s plan is unverified. Delivery there grants no public portfolio permission. The business mailbox is the destination for inquiries. Rebekah supplies public content and retains authority over sharing and publication.
- **Launch dependencies.** The 001 implementation status in the intent is a starting point. Its open T001, T023, T025, T057, T058, T060, T061, T063, T066 and T067 still gate launch, including provider budgets, acceptance evidence, recovery, deployment, manual device/accessibility review, final content and Google verification. The QR-006 policy amendment must be approved, published and reconciled with the in-progress Google data-access review before client verification is enabled. Use 001 browser/device coverage. Conversion and adoption targets await business data. [001 tasks](../001-radiant-images-website/tasks.md)
- **V1 scope.** The private feature ends at reading the selected session details. Scheduling, payments, contracts, client accounts, a document or status portal, an in-app client gallery, automated reminders, preparation guides, commerce, mini-session booking, referral codes, wardrobe tools, new CRM features and additional admin roles remain outside this release. Existing questionnaires continue to operate.
