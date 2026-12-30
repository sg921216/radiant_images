# Private participant check · T075

**Facilitator only.** Five first-time desktop visitors have completed the refreshed build. Next is [Mobile 1](#first-time-visitors). [Rebekah’s unassisted walkthrough](#rebekahs-walkthrough) remains open. Rebekah and the facilitator are outside the visitor count. See the [session record](acceptance.md#owner-confirmation-and-participant-evidence) for totals.

## Open the private rehearsal

**Hosted checks passed on December 30.** The [private refresh](acceptance.md#t075-december-30-private-refresh) keeps the archived web build and updates the private API, mailbox and tester. Desktop 2 through Desktop 6 used this build. Keep Desktop 1 with the previous API version. Do not replay that inquiry or count a diagnostic as a visitor.

To check the fixes locally, use the December 15 archive and Chrome on the studio workstation. This runs the archived Contact page against disposable Workers and a fresh synthetic database.

```powershell
pnpm exec tsx scripts/private-browser/open-participant.ts local-check
```

Expect **Local first submission and immediate retry passed. Two synthetic receipts.** This checks the test widget, public acceptance screen and mailbox. It cannot qualify a hosted build.

For an interactive local repeat, run `pnpm exec tsx scripts/private-browser/open-participant.ts local-desktop`. Wait for **Ready for local desktop practice**. The launcher checks the family journey, then opens a fresh Home window. If the window is hidden, open `http://127.0.0.1:4273/` in a fresh Chrome Incognito window on the same computer. Confirm the terminal says **local desktop practice** before entering anything. Only one launcher can use the loopback ports at a time.

Use a new fictional identity. Check Family and Connecticut, open Contact, and ask about an outdoor weekend session for four. Click **Send inquiry** once. Confirm the visible thank-you screen and **Local synthetic receipt observed** in the terminal. Close the practice browser and let the launcher exit before starting a hosted session.

### Before resuming hosted sessions

Steps 1 and 2 passed on December 30. Repeat them for a changed build. For the verified versions, proceed to the appropriate owner or visitor launcher. Keep the windows and terminal private during setup.

1. Update the private mailbox, tester and rehearsal API together using the [private rehearsal configuration](../../scripts/private-browser/prepare-rehearsal.ts). Use the isolated sharing-enabled loopback target with its synthetic recipients. Keep the original archive and deployment evidence. Record and pin the refreshed artifacts, digest and serving versions in the [launcher](../../scripts/private-browser/open-participant.ts). Repeat the private owner edit and restoration check on the refreshed pair.
2. Run `pnpm exec tsx scripts/private-browser/open-participant.ts check`. Require both first submission and immediate retry to pass, with a matching synthetic receipt and visible acceptance for each. Stop on any failure. Do not manually resubmit an uncertain inquiry.
3. Each owner or desktop launch runs a fresh first-press check in a separate browser before **Ready**. A full check uses three inquiry attempts. The private API permits five attempts per ten-minute window. If the launcher reports insufficient capacity, wait until the next window before starting a visitor. Keep all automated attempts out of the participant totals.

Use the studio workstation with the December 15 archive, the December 30 private module archive, the project dependencies, Chrome and the operator’s authenticated Wrangler account. From the project root in PowerShell run

```powershell
pnpm exec tsx scripts/private-browser/open-participant.ts owner
```

Wait for **Ready** and check that **Owner dashboard** and a separate, signed-out **Home** window are visible. Arrange them side by side. Keep this sheet out of Rebekah’s view. Do not start a timer or count a starter if setup stops. If account access fails, check `pnpm exec wrangler whoami` privately and restore the operator’s connection before retrying. Never paste account output, codes or private links into chat.

The launcher checks the pinned versions at entry and exit. It uses the isolated synthetic owner sign-in and a temporary browser profile. Leave the terminal running. Press Enter there once the original state is restored. If interrupted, check the synthetic share, owner sign-out and original publication before starting another session.

## Before the first session

The operator verifies the private Checkpoint B deployment against the build and fills in the following record. Keep this pair unchanged through both exercises. Use isolated data, sharing on, the synthetic mailbox, healthy test providers and approved sample portraits. Never use the public homepage or live-mail target for this exercise.

| Check | Observed value |
| --- | --- |
| Recorded baseline, UTC | [December 16 smoke](acceptance.md#t075-private-deployment) on the December 15 refresh, source based on `78d70ce` plus local mail guard, fixture `qa1127` |
| Web version and digests | `24c755cd-bd77-4a16-9d63-4933bb4edc0e` · [module and 71-file asset inventory](acceptance.md#t075-private-deployment) |
| Desktop 1 original API | `1a831f1e-14d1-4184-b8ce-25f9aaa363ca` · [module and schema 0004](acceptance.md#t075-private-deployment) |
| December 30 refreshed API | `be9672d6-2c82-488b-9c7b-d404bbbd2f3a` · [module, mailbox and tester versions](acceptance.md#t075-december-30-private-refresh) |
| December 30 automated owner smoke | Edit visible in 23.109 s. Restoration visible in 25.044 s. Editor and database matched the original. |
| December 30, 19:09 UTC | [Hosted first submission, rejection and immediate retry passed](acceptance.md#t075-december-30-private-refresh). Two matching synthetic receipts, 38 portraits, all four serving versions verified. |
| December 16 automated smoke | Edit visible in 23.609 s. Restoration visible in 25.079 s. Editor and database matched the original. |
| December 29 UTC, tester terminal | [Hosted pair and fixture checks passed](acceptance.md#t075--facilitated-session-setup). Verify the visible baseline before starting and keep both versions unchanged. |

Wait for both changes to appear within 60 seconds each and verify restoration before starting. If the pair changes, preserve all prior observations separately and repeat the deployment checks. Keep the tester’s working copy private. Transfer dated results and build references to [acceptance](acceptance.md#owner-confirmation-and-participant-evidence) without names, contact details, codes, private URLs or screenshots.

## First-time visitors

Invite one person who has never used the site. “Could you try a short photography website exercise on a phone or computer? We’ll give you fictional details. We’re testing the site, and you can stop at any time.” Arrange devices privately. Reserve one unused row before giving the goal.

For a desktop visitor, run `pnpm exec tsx scripts/private-browser/open-participant.ts desktop` in a fresh session. For mobile, use an operator-verified private mobile connection to this same pair. The desktop launcher is loopback-only. A resized desktop window does not establish a mobile visit. Use a different fictional family for each starter. Keep the details in the private working copy.

Use a fresh visitor window with Home loaded. Hand the visitor a unique fictional family’s details from the test fixture. For the first slot you can use this fictional card on the rehearsal only. “You’re Morgan Example, a parent in Connecticut. Your household includes two adults and two children aged four and seven. You prefer email at `family01@example.invalid` and are interested in a weekend outdoors.” Give the next visitor a different fictional identity. Read only this goal and start the timer.

> You’re planning family photos. Find a session that suits you, check whether the studio serves your area and ask the photographer about availability. Use the fictional family details you were given.

Stop the timer when acceptance appears. Record the first attempt even if a later attempt succeeds. Built-in hints and corrections before pressing Submit are allowed. A rejection on the first press, help with navigation or entry, or stopping early counts as a failure. Retain every starter. Do not replace unsuccessful visitors.

| Slot | Started | Accepted on first press | Help given | Stopped early | Seconds to acceptance |
| --- | --- | --- | --- | --- | --- |
| Mobile 1 | | | | | |
| Mobile 2 | | | | | |
| Mobile 3 | | | | | |
| Mobile 4 | | | | | |
| Mobile 5 | | | | | |
| Desktop 1 | Yes, December 30 UTC | No, verification requested | No | No, reached submission and ended at the warning | No visible acceptance |
| Desktop 2 | Yes, December 30 UTC, refreshed API | Yes | No | No | ≈114 s |
| Desktop 3 | Yes, December 30 UTC, refreshed API | Yes | No | No | 101 s |
| Desktop 4 | Yes, December 30 UTC, refreshed API | Yes | No | No | 120 s |
| Desktop 5 | Yes, December 30 UTC, refreshed API | Yes | No | No | 120 s |
| Desktop 6 | Yes, December 30 UTC, refreshed API | Yes | No | No | 100 s |

**Desktop 1, December 30, 2026 UTC.** The visitor chose a session, reached Contact and filled out the form in 3 minutes 50 seconds (230 seconds). The first send prompted verification. After further clicks the visitor saw **Check before sending again** and stopped without help. Receipt is unknown. The preparation time does not establish acceptance within four minutes. Keep this first-press failure in the cohort. Do not resend this inquiry. The launcher reported matching versions on exit.

**Desktop 1 follow-up.** A [diagnostic](acceptance.md#t075-inquiry-diagnostics) reproduced the verification rejection and subsequent warning on the earlier private pair. The [refreshed hosted checks and local practice](acceptance.md#t075-december-30-private-refresh) passed. Neither changes the original score.

**Desktop 2, December 30, 2026 UTC.** On the [refreshed pair](acceptance.md#t075-december-30-private-refresh), the facilitator reported unaided first-press acceptance in about 1 minute 54 seconds, under four minutes. The synthetic audit showed one successful send during the exercise, separate from the automated check. The launcher confirmed matching versions on exit.

**Desktop 3, December 30, 2026 UTC.** On the same refreshed pair, the facilitator reported unaided first-press acceptance in 1 minute 41 seconds, under four minutes. The private audit recorded one successful synthetic send at 19:20 UTC, separate from the 19:18 setup check. Serving versions matched on exit.

**Desktop 4, December 30, 2026 UTC.** On the refreshed pair, the facilitator reported unaided first-press acceptance in 2 minutes, under four minutes. The private audit recorded one successful synthetic send at 19:25 UTC, separate from the 19:22 setup check. Serving versions matched on exit.

**Desktop 5, December 30, 2026 UTC.** On the refreshed pair, the facilitator reported unaided first-press acceptance in 2 minutes, under four minutes. The private audit recorded one successful synthetic send at 19:32 UTC, separate from the 19:30 setup check. Serving versions matched on exit.

**Desktop 6, December 30, 2026 UTC.** The facilitator reported unaided first-press acceptance in 1 minute 40 seconds. The private audit recorded one successful synthetic send at 19:45 UTC, separate from the 19:43 setup check. Serving versions matched on exit.

**Remaining on the refreshed pair.** All five desktop starters succeeded without help on the first press in under four minutes. Mobile 1 through Mobile 5 remain open. Retain Desktop 1 in the overall tally and report the refreshed pair separately.

Report starters, assistance, abandonments, unaided first-press successes and rates for each group and overall. Require at least five starters per group and 90% combined, or nine successes for ten starters. Separately record whether each inquiry took under four minutes for [001](../001-radiant-images-website/plan.md#human-acceptance-protocol-a2). A form success establishes no live mailbox receipt.

## Rebekah’s walkthrough

Start with the private Admin dashboard loaded. Give Rebekah the goals without coaching. Observe the public site from another visible, signed-out window that was already open before the save. Record each save separately, including any repeat, with elapsed time to the new value. Leave the visitor window open without manually refreshing it.

**Read only the first goal to begin.**

> Please let the fictional client Avery Studio see their session details. Once we’ve confirmed they can see them, take away their access.

**Tester only.** A separate synthetic client window opens after a successful share. In that window request the email code. The receiver fills the test code privately. Verify it, observe the summary and tell Rebekah only that the client can see it. After she revokes access, revisit the same client window and verify that the summary cannot be read. Leave the signed-out Home window untouched. Record share, access before revocation, revocation and denial afterward separately. If the client window or receiver fails, record the interruption and do not infer a pass.

Give one remaining goal at a time. Supply two approved sample quotes, permitted portraits and fictional replacement values privately. Record each distinct save as a new line in your copy with the goal, outcome, help given, seconds, and whether the whole previous publication survived a rejection. Time the correction and each restoration separately.

| Read one goal aloud | Facilitator observation only |
| --- | --- |
| “Please publish these two sample comments. Once I’ve seen them, put the second one first.” | Use only permitted test quotes and attributions. Time initial publication and the changed order separately on Home. |
| “Please feature another approved portrait and update the introduction and the area served.” | Note the original values first. Confirm all three changes on Home. If saved together, label the shared time. |
| “Please change a social profile and the description people would see for Home in search.” | Use a fictional HTTPS profile such as `https://example.invalid/studio`. Check the footer destination and the live Home `<meta name="description">` in the visitor browser’s Elements panel. Search results are not the timer. |
| “Please add a session called Studio Mini that people can find in the portfolio and ask about.” | Before this goal, open Portfolio and Contact in signed-out windows. Check both the filter and the inquiry choice. No submission is needed. |
| “Please try to save a blank service area. Then correct it to Central Connecticut.” | Verify the previous publication stays complete after rejection. Record the corrected save separately. |
| “Please put the site back the way you found it.” | Time each restoration, confirm the original values in Admin and the visitor windows, and check the client remains private. |

| Goal | Unassisted outcome | Seconds per public change |
| --- | --- | --- |
| Share a synthetic session, then revoke it and verify loss of access | Guided practice verified access then denial on retry. Unassisted check pending. | Private |
| Publish two permitted testimonials and reverse their order | Guided practice passed. Unassisted check pending. | ≈8 s to publish, ≈8 s to reverse, ≈8 s to restore |
| Change the featured portrait, service area and introduction | Guided practice passed. Unassisted check pending. | 18.77 s together |
| Update a social profile and a page description | Guided practice passed. Unassisted check pending. | Profile 12.71 s, restoration ≈23.19 s. Description 19.37 s, restoration 3.18 s. |
| Add a session type available for photos and inquiries | Guided practice passed. Unassisted check pending. | 5.3 s on both pages. Removal took 11.3 s on Portfolio and ≈23.1 s on Contact. |
| Attempt an invalid save, then correct it | Guided rejection and correction. Unassisted check pending. | 8.2 s to correct |
| Restore the starting publication and check it again | Guided restorations confirmed. Unassisted check pending. | Home 22.45 s, profile ≈23.19 s, description 3.18 s, Portfolio 11.3 s, Contact ≈23.1 s |

Require every public change within 60 seconds, and the complete previous publication after every failed save. Compare with the [four journeys](quickstart.md#four-end-to-end-checks). Keep automation, operator smoke, physical-device review, first-time visitors and Rebekah’s results separate. Leave T074 on hold until T075 passes.

## Guided practice for private sharing

1. Rebekah opens **Clients**, chooses the fictional **Avery Studio** record and finds **Session sharing**. Leave the fixture address unchanged.
2. Under **Share by private link**, confirm the address is for that individual synthetic client and select **Share link** once. Wait for **Link ready to copy.** The launcher opens the client view separately. Keep the link private.
3. In the client window, the tester selects **Request email code**, waits for the synthetic receiver to fill the code and selects **Verify code**. Confirm that the first name and session type appear before proceeding.
4. Rebekah selects **Revoke link** on the client record. After **Link revoked.**, the tester reloads only the client window. Verify **This page is not available.** and no remaining summary. The original Home window stays open.

| Attempt | Share | Client before revocation | Revoke | Same client after reload |
| --- | --- | --- | --- | --- |
| First, guided | Confirmed | Unconfirmed | Confirmed | Unconfirmed |
| Retry after guidance | Confirmed | Name and session type visible | Confirmed | Unavailable, details gone |

## Guided practice for testimonials

Use this section for a coached run. Keep it out of sight during an independent attempt. Only use the following fictional entries on the private rehearsal. Never use them for a public testimonial or as proof of client permission.

| Order | Quotation | Attribution |
| --- | --- | --- |
| A | Our children felt comfortable from the start. | Sample Family A |
| B | We loved having three generations in one portrait. | Sample Family B |

1. **Establish the baseline.** Keep Admin and the already-loaded signed-out Home visible side by side. On Home scroll past the gallery to **Kind words**. This section is absent when there are no entries. Note the original count and order privately. Leave existing entries untouched.
2. **Enter both comments.** In Admin open **Testimonials**. Under **Home testimonials**, choose **Add testimonial**. Enter A’s quotation and attribution. Confirm permission for the fictional exercise after typing both values. Add B in the same way. Editing either field clears its permission checkbox. If there are fewer than two free slots, pause and leave the originals intact.
3. **Time publication.** Start a stopwatch at the click on **Save testimonials**. Look for **Saved. Public pages refresh within 60 seconds.** in Admin. Stop only when both new comments and attributions appear in the signed-out Home window, A above B, each once. Record the seconds without refreshing Home.
4. **Time the reversal.** In B’s block select **Move testimonial N up** once. With no prior entries this is **Move testimonial 2 up**. Confirm B now sits directly above A in the editor. Reset the timer, select **Save testimonials** and time Home until B appears above A. Check for duplicates and unchanged originals.
5. **Time restoration.** In Admin use **Remove testimonial N** for each sample only. Check the attribution after each removal because numbering changes. Confirm the original list, then time one **Save testimonials** until Home matches its baseline. If it started empty, **Kind words** should disappear. Reopen the Admin editor to check the restored list.

Count each save separately. If a change takes over 60 seconds, record it as late even if it appears later. Record an untimed change as untimed. If a save fails, keep the draft open, verify the whole prior publication is still visible and record the failed attempt before any retry.

| Attempt | Observed on signed-out Home | Seconds from click | Help given | Result |
| --- | --- | --- | --- | --- |
| Publish A then B | A above B | ≈8 s | Guided | Within 60 s |
| Reverse to B then A | B above A | ≈8 s | Guided | Within 60 s |
| Restore original list | Starting state restored | ≈8 s | Guided | Within 60 s |

## Guided practice for the remaining public edits

For each exercise, note the original values in your private copy before typing. Time each save and restoration from the click to the observed change in the appropriate visible, signed-out window. Keep the browser on the same page without refreshing.

| Exercise | Steps in Admin | Check in the visitor window |
| --- | --- | --- |
| Home | In **Site content → Home**, select a different approved **Hero photograph**. Set **Service area** to “Connecticut River Valley” and **Home introduction** to “Family portraits in every season.” Select **Save Home** once. | All three changes appear together on Home. |
| Rejection and correction | Clear **Service area** and try **Save Home**. Check for an error. After verifying the previous publication, enter “Central Connecticut” and save again. | No published value changes on rejection. Time the successful correction separately. Restore the three original Home values in one additional save. |
| Social profile | In **Site content → Social links**, update a test profile, or choose **Add profile** if none exists. Use “Studio sample” and `https://example.invalid/studio`. Select **Save social links**. | In the Home footer, verify the label and hover to check the destination without opening it. Restore the original profile or remove only the sample, then save again. |
| Page description | In **Site content → Page descriptions**, set **Home description** to “Connecticut photography for families celebrating a new arrival or a milestone together.” Select **Save descriptions**. | Before saving, inspect the live Home page’s `meta[name="description"]` under **Elements** in browser developer tools. Watch its content change. Restore the exact prior entry, including a blank default, and save again. |
| Offered category | Open signed-out Portfolio and Contact in separate visible windows before saving. In **Categories**, choose **Add category**, name it “Studio Mini” and check **Show in Portfolio** and **Offer for inquiries**. Select **Save categories**. | Time the Portfolio filter and Contact session type separately. Check the inquiry choice without submitting. Remove only the unused test category, save again and check its absence from both pages. |

After the last restoration, reopen the editors and compare them with the starting values. Close the session using Enter in the launcher terminal. Record whether the closing version check matched. Keep failed, repeated, assisted and untimed attempts distinct.

| Attempt | What to verify | Observed result | Seconds from click |
| --- | --- | --- | --- |
| H1 · Save Home | New sample portrait, introduction and Connecticut River Valley appear together | Guided, all three appeared together | 18.77 s |
| H2 · Blank area | Admin rejects the save and the entire H1 publication remains visible | Guided, rejected with all three H1 values intact | No successful save expected |
| H3 · Correct area | Central Connecticut appears with the same portrait and introduction | Guided, only the area changed | 8.2 s |
| H4 · Restore Home | Original portrait or artwork, text and area match in Home and Admin | Guided, all three originals matched in Home and the reopened editor | 22.45 s |
| S1 · Profile | New footer label and correct destination | Guided, Studio sample appeared and the hover address matched | 12.71 s |
| S2 · Restore profile | Original footer matches | Guided, footer restored and reopened editor showed zero profiles | ≈23.19 s |
| D1 · Description | New Home metadata appears | Guided, full sentence appeared in the Home description metadata | 19.37 s |
| D2 · Restore description | Original Home metadata matches | Guided, metadata and reopened editor matched the originals | 3.18 s |
| C1 · Add category | Studio Mini appears in Portfolio and Contact | Guided, Studio Mini appeared in both lists | Portfolio 5.3 s / Contact 5.3 s |
| C2 · Restore categories | Studio Mini disappears from both and all original categories remain | Guided, the original lists matched in both windows and reopened Admin | Portfolio 11.3 s / Contact ≈23.1 s |

## Studio review after the exercises

- **Content.** Keep the existing copy and sample-photo approval. Compare the final titles, descriptions, business details, prices, terms, local wording and social destinations with the shipped pages. Confirm permission for each testimonial and attribution.
- **Portraits.** Match each photograph selected for publication to its permission record, including guardian consent where applicable. Keep the private records with the studio. Remove or hold anything without permission.
- **Pixieset.** Use a synthetic gallery on the studio’s plan. Check password denial and authorized access, allowed and blocked downloads, saved favorites, access after expiry and exclusion from search indexing. Record each observed result separately in [acceptance](acceptance.md#owner-confirmation-and-participant-evidence). A missing search result alone does not verify exclusion.
- **Google.** Hold the [prepared reply](../../002-brief.md#follow-up-for-rebekah) until the studio is ready. Check the current review status first. If still open, reply in the existing review thread. Retain the sent reply and confirmation privately. Record the date, confirmation status, outcome and requested changes separately from Google’s final decision.
