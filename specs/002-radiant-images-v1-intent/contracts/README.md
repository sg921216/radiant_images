# Radiant Images V1 interface contracts

[OpenAPI 0.3.0](openapi.yaml) describes the planned Worker API for the four stories in the [V1 specification](../spec.md). The [0.2.0 route and requirement mapping](../../001-radiant-images-website/contracts/README.md) remains the reference for inherited behavior. Existing operations are included in full in 0.3.0 so contract tests can use a single local document.

## Compatibility and cutover

| Consumer | Change required during implementation |
| --- | --- |
| Shared validation, React loaders, API handlers | Deploy compatible readers and writers together. Gallery data uses nullable `categoryId`. Clients and inquiries select a `sessionTypeId`. A client response also supplies `sessionTypeName`. Keep the three fixed `Package.shootType` keys in pricing responses and immutable service-page routes. |
| [Worker integration harness](../../../apps/api/tests/helpers/app.ts) | Load 0.3.0. Assert request and response shapes for the new operations, including failure responses, absent secrets and cross-link refusals. |
| [Contract tests](../../../scripts/tests/contracts.test.ts) and [declaration tests](../../../scripts/tests/contract-declarations.test.ts) | Load 0.3.0. Extend applicable declarations for session rate limits, provider outcomes, share conflicts, owner authorization and required private response headers. |
| [Performance profile](../../../e2e/performance.spec.ts) | Load 0.3.0, populate the new reads and exercise view, verify and forget explicitly. The existing enumeration covers JSON GETs only. Time the code-request provider deadline separately. |

The migration, API and web cutover needs one private or maintenance window. Revalidate or expire cached 0.2.0 bootstrap responses before opening the 0.3.0 web client. Public bootstrap uses a 20-second shared cache, browser revalidation and the existing 25-second visible refresh. Old open tabs need a reload into the new build. See the [implementation plan](../plan.md) for the cutover and recovery decision.

## Web routes

| Route | Observable behavior |
| --- | --- |
| `/` | Prerendered Home with hero or decorative fallback, introduction, service area, Book / Inquire to Contact, direct Portfolio action, remaining photos and approved testimonials. Preserve the six established header links. |
| `/portfolio`, `/portfolio?category={id}` | Prerender the page and use `/portfolio` as its canonical URL. Filter ordered, published photos in the browser. General and photos in withdrawn categories remain in All. An invalid or withdrawn filter opens All. An empty active filter explains the result and offers All. A failed photo leaves other photos and navigation usable. |
| `/maternity`, `/newborn`, `/family` | The linked category retains its fixed page and pricing. Show approved service-area wording on Newborn and Family. A linked Portfolio category offers its service page and inquiry action. |
| `/contact`, `/contact?sessionTypeId={id}` | Preselect an offered type by its stable ID. An unlinked Portfolio category offered for inquiries opens this URL. A portfolio-only category has no category-specific inquiry action. An unknown or withdrawn preselection requires a current choice. The API rechecks eligibility on submit. |
| `/about`, `/faq` and the other marketing pages above | Prerender all eight marketing pages with their distinct approved shipped metadata, canonical URLs and approved JSON-LD readable from raw HTML. Apply saved overrides in the browser. The configured ordinary social links appear in each footer. Empty lists leave no section or space. |
| `/s/:token` | Direct navigation and reload render a private session page. A fresh browser sees no identity or details. A single paste/autofill-friendly input accepts a code. A verified browser can forget its access. Omit blank summary lines, retain line breaks and offer retry on load failure without partial disclosure. |
| `/admin/clients/:id`, `/admin/clients`, `/admin/gallery` | Authorized owner edits and shares details and manages photo tags and client types. Display only redacted code emails in the existing client history. Preserve an assigned, withdrawn type during unrelated edits. |
| `/admin/categories`, `/admin/testimonials`, `/admin/site` | Authorized owner editors for the category list, testimonials, Home, page descriptions and social links. A failed save retains the draft in the active authorized session, identifies the field or dependency, and preserves the previous full publication. |

The application sitemap contains the eight canonical marketing URLs. Private session, questionnaire and admin routes use private fallback handling and stay out of it. Serve private pages with `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` and `Referrer-Policy: no-referrer`. Add no third-party script. The standalone informational homepage and 001 questionnaire invitation flow retain their existing entry points.

## Sharing and delivery

- The API uses a JSON body on each of the four anonymous `/client-session/*` POSTs. It receives no link token, access code or grant in API paths or queries. The initial web navigation necessarily includes the link token. Exclude it from all request, error, trace and browser evidence.
- With sharing off, every client operation returns the same 404 body, including with a previously valid grant. Apply this check before token, rate, code or dispatch work. While enabled, altered or malformed token strings, revoked shares, deleted clients and unknown shares produce that same response. The generic bad-request response is for an invalid request envelope. A wrong code receives one neutral verification refusal.
- Owner authentication and authorization precede all owner state reads and writes. Enabling sharing with the release switch off returns `session_sharing_off` without issuing a link. A new share confirms the displayed address. Compare it with the effective address atomically, and ask the owner to reconfirm if it changed. The effective address is the separate override or the client’s saved email. Changing the override, including entering or clearing it, revokes the current share. Editing the client email while an override remains in effect preserves sharing.
- A new admitted code request replaces the earlier code at once. One request can issue at most one message. An attempt refused by the one-minute or rolling 24-hour cap leaves the code and its original deadline intact. Check the rolling ten-minute wrong-attempt window atomically before comparing or consuming a code. Ten wrong attempts block correct attempts too until the window permits them. The client can request another code subject to the same send limits.
- A 202 means Gmail accepted the message. A matching code may still arrive after uncertain dispatch. Explicit replacement invalidates it. A definite rejection discards only that failed issuance. A failed history write after acceptance records a sanitized reconciliation signal. Repair redacted history without resending mail. Record delivery to a mailbox separately. Owner history never contains a usable code, link or grant.
- Each verified browser keeps a grant for a single link, expires after 30 days and can forget itself. Keep the grant under a derived per-link browser storage key and the summary only in memory. Recheck active sharing and recipient binding on each load. Owner revocation and deletion close access immediately. Global suspension preserves the underlying share and its original expiry clocks. Recovery clears all links, codes and grants. See the [data model](../data-model.md).

## V1 requirement traceability

| Requirement | Interface and acceptance check |
| --- | --- |
| FR-001 | Owner GET/PUT `/admin/clients/{id}/session-share`, PUT `/admin/clients/{id}/session-details` and PUT `/admin/clients/{id}`. Test unique-address confirmation, nonblocking duplicate warning, separate-address transitions, repeat share/revoke, owner denial and fresh links. |
| FR-002 | The four `/client-session/*` POSTs, private page and owner email history. Test explicit request, recent code only, expiry, two clients, redacted history, no other verification activity and forgetting one browser. |
| FR-003 | Strict `ClientSummary` in view and verify. Seed markers in private notes, contact details, email history, checklist and questionnaire answers. Verify only four fields and current edits can be seen. |
| FR-004 | All private operations. Test neutral unavailable, no recipient hints, concurrent resends and replays, rolling limits and numeric `Retry-After`. A throttled request leaves the active code unchanged. |
| FR-005, FR-006 | `POST /inquiries` and Contact. Check existing required rules plus due date by immutable Maternity/Newborn key, dates in owner timezone, preferred timeframe, participation, hidden values and stale types. |
| FR-007, FR-008 | `POST /inquiries` retains two-minute dedupe and Turnstile. Check 202/502/504 separately, input retention and absence of inquiry content from storage and evidence. |
| FR-009 | `PUT /admin/home`, `GET /public/bootstrap`, Home and gallery DELETE. Check a published hero, clear/fallback, suppressed duplicate and `409 image_in_use`. |
| FR-010 | Bootstrap, gallery POST/PATCH, Portfolio and Contact preselection. Check General, withdrawn, empty, solitary and broken photos, ordering, and category actions for linked, unlinked offered and portfolio-only entries. |
| FR-011 | `GET/PUT /admin/categories`, bootstrap, gallery, client and inquiry operations. Check rename, flags, General, linked services/pricing, in-use rejection by dependency and atomic full-list replacement. |
| FR-012 | `GET/PUT /admin/testimonials`, `PUT /admin/social-links` and bootstrap. Check order, fresh permission on changed words, plain text, HTTPS and empty sections. |
| FR-013 | `GET /admin/site-content`, `PUT /admin/home`, `PUT /admin/page-descriptions`, `PUT /admin/social-links`, bootstrap and all marketing routes. Compare raw approved metadata/JSON-LD and visible content, then edited browser state. |
| FR-014 | All owner writes. Inject validation and transaction failures, repeat saves, check audit redaction and observe public publication within 60 seconds including cache age. |
| QR-001, SC-005 | Private session, Portfolio, Contact and owner controls. Test keyboard, live feedback, fresh contexts and focus. Complete manual screen-reader review and 320/768/1280 px checks. |
| QR-002, SC-005 | Populated Portfolio and verified session. Measure five cold visits using the 001 mobile profile, with the 3-second usability target. Separate field and lab Web Vitals. |
| QR-003, QR-004 | Private headers on every client-session response, including errors, strict field allowlists, server owner guard, synthetic fixtures, artifact scanning and 001 media boundaries. |
| QR-005 | Client deletion closes associated session state. Recovery from v1/v2 honors deletion receipts, resets all links/grants and preserves testimonials independently. Exercise the private restore rehearsal. |
| QR-006 | Retest historical routes and contract behavior. Verify sharing-off semantics in the deployed target. Verify the published privacy amendment, review notification when applicable and live evidence before enabling sharing. |
| SC-001 | Run the two-client disclosure matrix and next-load edit checks. Count at least ten predeclared real access-code requests with actual receipt within five minutes, separate from automated provider tests. |
| SC-002 | Compare actual inquiry emails with applicable fields. Count at least ten predeclared live mailbox checks. Count all starts and report rejected and uncertain outcomes separately. |
| SC-003 | Test Home → Portfolio → service or preselected Contact and portfolio-only behavior. Record first-time visitor cohort results separately. |
| SC-004 | Owner walkthrough covers one share/revoke and each editor. Check saved public edits within 60 seconds and the last complete publication after a failed save. |
| SC-006 | Fetch the eight shipped pages with scripts disabled and compare metadata, matching visible business values and sitemap membership. Recheck after hydration and compare release behavior with the public privacy policy. |

The [quickstart](../quickstart.md) defines the runnable validation sequence. The contract and traceability describe acceptance conditions. Deployed, human and mailbox results belong in release evidence.
