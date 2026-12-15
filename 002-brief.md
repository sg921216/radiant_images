# Radiant Images V1 · Feature 002 handoff

**December 15, 2026** · Branch `002-radiant-images-v1-intent` · [68 of 80 top-level tasks complete](specs/002-radiant-images-v1-intent/tasks.md)

**T071 stopped before completion on December 15.** Leave Admin and Contact closed.
Do not submit, resend or request acceptance for this run. The application recorded
four official receipts. All six delivered inquiries matched in under nine seconds.
Only the informational homepage and privacy policy had launched publicly.

## Inquiry trial (T071)

The [trial record](specs/002-radiant-images-v1-intent/acceptance.md#t071--resuming-the-original-run-december-15-utc)
identifies run `t071-20261203-owner-read` and candidate `ri-45d6553346fb`.
At 18:03:38 and 18:04:36 UTC the operator observed `closing` with `failed=true`.
The original claim and configuration hold were still present. Sharing was off.
The exact cause is unconfirmed. Renewing a login cannot reopen this run.

- **01–04** each had one accepted submission and one recorded, matching receipt.
- **05–06** each had one accepted submission. The local checker matched the two
  original mailbox messages in 7.327 and 7.054 seconds respectively. Neither
  result is an official receipt. The desktop file **Radiant Images Trial.html**
  preserves the six timings and links to the [local checker](http://127.0.0.1:4274/).
  See the [offline review instructions](specs/002-radiant-images-v1-intent/quickstart.md#reviewing-the-remaining-messages-together).
- **07–10** had no attempts. The ten-case delivery gate remains open.

The [four remaining scenarios](specs/002-radiant-images-v1-intent/quickstart.md#field-checks-for-the-remaining-four-scenarios)
now cover all 18 inquiry fields in the isolated mailbox. The Desktop report lists
the expected fields and omissions. These tests leave 01–06 unchanged. The new
tester and comparison code remains local. Use it only with a fresh authorized
roster and the matching tester configuration.

The renewed owner approval was saved at 18:01:15 UTC. The last write to the
failed claim was at 18:01:38 UTC. All six request IDs were reconciled with HTTP
202, and no previous runner was active. The [protected recovery](https://github.com/sg921216/radiant_images/actions/runs/49613425751)
sealed the failed result at 18:19:43 UTC and released the hold and claim.
The [private API returned to sending disabled](https://github.com/sg921216/radiant_images/actions/runs/49613837149).
The original approval covered ten named cases only. No replacement run is authorized.

A temporary owner approval lapse can pause an **active** run and preserve its
original six submissions for a restart at case 07. This run reached a terminal
failure. It cannot accept more receipts. T071 requires a new approved roster of
ten distinct IDs and a new run ID. Keep the old results for reference.

[Watch the autofill walkthrough](specs/002-radiant-images-v1-intent/evidence/t071-autofill-walkthrough.webm)
for a local demonstration with synthetic mail.

## What passed

- **Checkpoint A** covered migration and recovery, verified client session summaries and Contact
  inquiries on a private deployment with synthetic mail.
- **Automated Checkpoint B** added Portfolio and service discovery plus Rebekah’s Admin editors.
  All 85 local browser checks passed. Visitors saw saved changes within the 60-second target.
  The team deployed the private rehearsal build for the human walkthrough.

## Remaining release work

- **T075 → T074.** On December 15 an authenticated owner edit appeared in a separate visitor
  window in 22.775 seconds. Restoration took 24.551 seconds. No participants had started.
  Run Rebekah’s unassisted walkthrough and recruit
  at least five mobile and five desktop first-time visitors. At least 90% must succeed on
  their first submission without help. Then verify the production bundles privately with sharing off.
- **T063, T065, T076.** Finish release controls and rehearse cutover and both rollback paths.
  The [gap in historical portrait exposure records](specs/002-radiant-images-v1-intent/acceptance.md#build-exposure-inventory)
  still blocks promotion.
- **T067–T070.** Complete device and screen-reader checks, release performance and cost
  measurements, full CI, content and photo approvals, Pixieset checks and the ten inherited
  [001 launch gates](specs/001-radiant-images-website/tasks.md).
- **T072–T073 apply only to enabling session sharing.** The approved privacy wording went live
  December 3. Google reviewer notification remains unconfirmed. After T072, run the separate
  ten-client verification-code trial and check Gmail capacity. A sharing-off launch still
  requires T071 and every other launch gate.

**Before switching branches**, preserve the local changes. Branch HEAD is `d18792e`, while
the trial uses `45d6553`. The tester gateway, owner approval work and latest acceptance notes
include uncommitted files. The root `todo.md` describes the earlier 001 handoff.
