# Radiant Images V1 · Feature 002 handoff

**December 28, 2026 Eastern** · Branch `002-radiant-images-v1-intent` · [70 of 80 top-level tasks complete](specs/002-radiant-images-v1-intent/tasks.md)

The [read-only Cloudflare check](specs/002-radiant-images-v1-intent/acceptance.md#december-29-private-readiness-checks)
confirmed that both private participant modules still match the archived build. The app
and API domains lead to the protected mail tester. Use the private rehearsal gateway for
participants. Keep that deployment in place until both human exercises finish.

**The [public homepage](https://radiantimagesct.com/) is updated.** The three session
headings open email drafts using the existing address. The [privacy policy](https://radiantimagesct.com/privacy)
is unchanged. The full application is still private. Its [latest hosted check](specs/002-radiant-images-v1-intent/acceptance.md#december-15-hosted-refresh)
verified an owner edit and restoration in a separate visitor window. Live trial sending remains disabled.

## Follow-up for Rebekah

- **Google review is pending.** The studio plans to notify the reviewer when ready.
  The homepage changes left the December 3 policy wording unchanged. Confirmation
  that the reviewer received that update is still pending. Keep the reply date,
  outcome and any requested changes. The draft below remains unsent here.

  > We updated https://radiantimagesct.com/privacy on December 3 to clarify that the owner’s existing Gmail access also sends verification codes requested by clients for their own shared session links. Please include this clarification in the pending review.

- **Visitor results.** The requester is the tester. Use the [participant sheet](specs/002-radiant-images-v1-intent/participant-check.md)
  for the next ten first-time visitors. The owner clarified that prior testing was synthetic.
  Rebekah’s unassisted walkthrough and the first-time visitor check still need to run
  on the same private build. Include at least five mobile and five desktop starters.
  Record the date, tested build, starts and unaided first-submit successes for each
  group in [the evidence log](specs/002-radiant-images-v1-intent/acceptance.md#december-15-hosted-refresh).
  Count anyone who stops.
  The combined target is at least 90%. Keep names and client details out of the log.
- **Photo permissions and delivery.** Rebekah approved the current copy and sample photos
  for now. Confirm permission for each identifiable subject, including guardian permission
  where applicable. For client photo delivery through Pixieset, check the studio’s plan for passwords,
  download controls, favorites, expiry and exclusion from search indexing.
- **Hands-on checks.** The synthetic pricing print previews and PDFs passed visual
  inspection. Phone, screen-reader and physical print checks remain. Record the
  device, browser, assistive technology and observed result.
- **Mail capacity.** Confirm the connected sender’s account type and the studio’s usual
  outgoing mail on a busy day. The peak model already calls for 1,020 messages per day
  before ordinary mail. See the [capacity comparison](specs/002-radiant-images-v1-intent/acceptance.md#t071-and-t073--delivery-evidence).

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
- **Signing-key rotation** passed the [local retirement and recovery checks](specs/002-radiant-images-v1-intent/acceptance.md#protected-rotation-and-rollback).
  The protected step ends with traffic blocked. The hosted rehearsal and public
  opening checks remain outstanding.

## Remaining release work for the deployment team

- **T075 → T074.** Record the owner walkthrough and its tested build. The refreshed private pair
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
  Scheduled Gmail health passed on December 28. Finish the Google review and confirm
  cleanup of temporary credentials before closing 001 T067.
- **T072–T073 apply only to enabling session sharing.** The approved privacy wording went live
  December 3. Google reviewer notification remains unconfirmed. After T072, run the separate
  ten-client verification-code trial and check Gmail capacity. A sharing-off launch still
  requires matching T071 evidence and every other launch gate.

**Before switching branches**, preserve the local changes. The public branding commit is
[`7ebdb1a`](https://github.com/sg921216/radiant_images/commit/7ebdb1a6a91c9614194579f7cc37aa4b21ae0857).
The closed trial used `45d6553`. The feature workspace includes uncommitted release tooling
and acceptance notes. The root `todo.md` describes the earlier 001 handoff.
