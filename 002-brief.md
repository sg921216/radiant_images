# Radiant Images V1 · Feature 002 handoff

**December 15, 2026** · Branch `002-radiant-images-v1-intent` · [70 of 80 top-level tasks complete](specs/002-radiant-images-v1-intent/tasks.md)

**The [public homepage](https://radiantimagesct.com/) is updated.** The three session
headings open email drafts using the existing address. The [privacy policy](https://radiantimagesct.com/privacy)
is unchanged. The full application is still private. Its [latest hosted check](specs/002-radiant-images-v1-intent/acceptance.md#december-15-hosted-refresh)
verified an owner edit and restoration in a separate visitor window. Live trial sending remains disabled.

## Follow-up for Rebekah

- **Google review is pending.** Check the existing review thread for confirmation of the
  December 3 policy update. If it has not been sent, the following draft is ready to use.
  Keep the reply date, outcome, any requested changes and applicable limits. No message was sent in this update.

  > We updated https://radiantimagesct.com/privacy on December 3 to clarify that the owner’s existing Gmail access also sends verification codes requested by clients for their own shared session links. Please include this clarification in the pending review.

- **Visitor results.** Rebekah’s walkthrough and ten synthetic examples are confirmed.
  The separate first-time visitor check uses at least five mobile and five desktop starters.
  If it has already happened, record the date, tested build, starts and unaided first-submit
  successes for each group in [the evidence log](specs/002-radiant-images-v1-intent/acceptance.md#december-15-hosted-refresh).
  Otherwise run it on the same private build as the walkthrough. Count anyone who stops.
  The combined target is at least 90%. Keep names and client details out of the log.
- **Photo permissions and delivery.** Rebekah approved the current copy and sample photos
  for now. Confirm permission for each identifiable subject, including guardian permission
  where applicable. On the studio’s Pixieset plan, record a pass or failure for passwords,
  download controls, favorites, expiry and exclusion from search indexing.
- **Hands-on checks.** Arrange the remaining phone, screen-reader and pricing print/PDF
  reviews. Record the device, browser, assistive technology and observed result.

**T071 passed.** The tester inspected and accepted all ten [December 15 deliveries](specs/002-radiant-images-v1-intent/acceptance.md#t071--fresh-inquiry-cohort-december-15).
The protected workflow recorded ten matching receipts and [closed the trial](https://github.com/sg921216/radiant_images/actions/runs/49629106292).
Delivery took 5.691 to 7.961 seconds. All 103 expected values and 77 required
omissions matched. The desktop report **Radiant Images Trial.html** includes
both runs. Neither roster can accept more submissions.

The passing record covers `t071-20261215-fields` on candidate `ri-45d6553346fb`.
Recheck the exact web, asset and API manifests and both private delivery profiles
before promotion. Sharing stayed off. The trial released its hold and claim.
The [private API returned to sending disabled](https://github.com/sg921216/radiant_images/actions/runs/49629295415)
on 100% of traffic. Only the informational homepage and privacy policy had launched publicly.

## Previous inquiry trial (T071)

[The original run](specs/002-radiant-images-v1-intent/acceptance.md#t071--resuming-the-original-run-december-15-utc)
had six deliveries, four official receipts and two local matches. [Recovery](https://github.com/sg921216/radiant_images/actions/runs/49613425751)
sealed the failed result and released ownership. No previous case counted toward
the replacement run. The earlier failure’s exact cause remains unconfirmed.
Isolated tests verified continuation after approval renewal and a single retry
of a temporary inspection failure. Neither path retries a send.

[Review the field checks](specs/002-radiant-images-v1-intent/quickstart.md#field-checks-for-the-remaining-four-scenarios)
or [watch the local autofill walkthrough](specs/002-radiant-images-v1-intent/evidence/t071-autofill-walkthrough.webm)
for a demonstration with synthetic mail.

## What passed

- **Checkpoint A** covered migration and recovery, verified client session summaries and Contact
  inquiries on a private deployment with synthetic mail.
- **Automated Checkpoint B** added Portfolio and service discovery plus Rebekah’s Admin editors.
  All 85 local browser checks passed. Visitors saw saved changes within the 60-second target.
  The team deployed the private rehearsal build for the human walkthrough.

## Remaining release work for the deployment team

- **T075 → T074.** Link the walkthrough to its tested build. The refreshed private pair
  needs matching participant evidence. Once complete, verify the production bundles privately
  with sharing off. The refreshed rehearsal uses a synthetic mailbox.
- **T065, T076.** T063 is complete. Finish release controls and rehearse cutover and both rollback paths.
  The [gap in historical portrait exposure records](specs/002-radiant-images-v1-intent/acceptance.md#build-exposure-inventory)
  still blocks promotion.
- **T067–T071.** Complete performance and cost measurements, full CI, the owner checks above
  and the ten inherited
  [001 launch gates](specs/001-radiant-images-website/tasks.md).
  All three current package manifests differ from the approved ten-delivery trial.
  A new protected T071 run on the final package needs a fresh approved roster.
  Scheduled Gmail health passed on December 15. Finish the Google review and confirm
  cleanup of temporary credentials before closing 001 T067.
- **T072–T073 apply only to enabling session sharing.** The approved privacy wording went live
  December 3. Google reviewer notification remains unconfirmed. After T072, run the separate
  ten-client verification-code trial and check Gmail capacity. A sharing-off launch still
  requires matching T071 evidence and every other launch gate.

**Before switching branches**, preserve the local changes. The public branding commit is
[`7ebdb1a`](https://github.com/sg921216/radiant_images/commit/7ebdb1a6a91c9614194579f7cc37aa4b21ae0857).
The closed trial used `45d6553`. The feature workspace includes uncommitted release tooling
and acceptance notes. The root `todo.md` describes the earlier 001 handoff.
