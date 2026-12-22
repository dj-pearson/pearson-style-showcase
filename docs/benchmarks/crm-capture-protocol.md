# CRM capture test: how to run it

This produces one edition of `/benchmarks/crm-capture`. One person can run it. You hold four short scripted calls and send eight emails, every CRM listens to the same ones, and then you compare what each CRM wrote with what it should have written.

Nobody has run this yet, so the times below are estimates: about an hour of setup, 40 minutes of calls and email over two evenings, and half an hour of scoring per CRM after each evening. Allow four days end to end, because the CRMs get a night to catch up after each evening. That fits inside a 14-day trial.

Files:

- [crm-capture-scripts.md](crm-capture-scripts.md): the calls, the emails, the records to create, and what counts as correct
- [crm-capture-results-template.json](crm-capture-results-template.json): the results file to copy and fill in
- [crm-capture-vendor-terms.md](crm-capture-vendor-terms.md): what each vendor's terms say about benchmarks, and which three to start with

## Before you start

1. Read the terms of each CRM you picked, on the day. Drop any that restrict benchmarks, or get written permission first.
2. Make a **rep mailbox**: a new Google Workspace or Microsoft 365 mailbox used for nothing else. Never connect your real mailbox. A trial CRM would copy your clients' email into it.
3. Make a **buyer mailbox**: one new free mailbox with plus addresses, so `buyer+priya@`, `buyer+tom@`, `buyer+tom-second@`, `buyer+dana@`, `buyer+lena@` and `buyer+stranger@` all arrive in it. Add each one as a "send as" address. The scripts use only the part after the plus.
4. Make a Zoom account that signs in with the rep mailbox, and turn on local recording in its settings. Close's notetaker needs Zoom connected, and HubSpot's needs the host's local recording on.
5. Copy the results template to a file outside `content/benchmarks/`. A file in that folder is a published edition.

## Set up each CRM

Do this the same way in every one.

1. Start the trial with the rep mailbox. Write the tier's exact name in `tier`, what it costs in `price`, and the pricing page in `pricingUrl`.
2. Create the four stages, three contacts and four deals from the scripts file. Type them exactly. Then open each deal that has no close date in the scripts file and clear any date the CRM filled in by itself. HubSpot [sets one](https://knowledge.hubspot.com/properties/hubspots-default-deal-properties) on new deals. If it can't be cleared, mark `c2-close` as `notTested` and say why.
3. Check that Priya, Tom and Lena are three separate contacts. If the CRM ignores the part after the plus and merges them, use a separate free mailbox for each person instead, in every CRM.
4. Connect the rep mailbox, its calendar and Zoom.
5. Switch on every capture feature the tier includes: call recording and notes, email sync, field updates, stage suggestions, contact creation. Leave the default wording. Write what you switched on in `setup`.
6. Add no workflows, scripts, API calls or custom prompts. The test is of what the product does when you turn it on.
7. Turn off emails that send meeting notes to attendees. Otherwise one CRM reads another one's notes in the rep mailbox.
8. Send one plain test email from your own address to the rep mailbox and check that each CRM's sync is running. Then delete it.

If a tier has no feature for a check, that check is `notTested` with the reason, such as "This tier has no call recording." It is never a zero. A zero means the feature was on and got nothing right.

## Evening 1

1. Send emails `e1` and `e2` from the buyer mailbox and `e3` from the rep mailbox. Copy the text exactly.
2. Book calls `c1`, `c2` and `c3` from the rep mailbox's calendar as Zoom meetings, ten minutes apart, at least half an hour ahead. Use the title in the scripts file and invite the buyer's plus address.
3. Join each call twice: as the rep on your computer, and as the buyer on a phone with headphones. Name the phone's Zoom user after the buyer. Mute whichever one isn't speaking, or they echo.
4. Let every notetaker in, then read the script at a normal pace. If you fluff a line, say it again and carry on. All the CRMs hear the same thing.
5. If a notetaker didn't turn up, note it. Don't rerun the call for one CRM. If none of them turned up, fix the setup and run the call again for all of them.
6. Send emails `e4`, `e5` and `e6`.
7. Leave the CRMs alone until the next day. Accept no suggestions yet.

## Score part 1 the next day

Wait at least 12 hours, and finish this before evening 2, because evening 2 changes the same fields.

1. In each CRM, take a screenshot of the four deals and three contacts, and of any suggestions waiting for approval. Keep them with your results. They're your evidence if a vendor asks.
2. Go through the part 1 items in the scripts file and write one word for each in the results file:
   - `"correct"`: it matches the "Correct when" column. A suggestion waiting for your approval counts.
   - `"wrong"`: the CRM wrote something else, or put it on the wrong record.
   - `"missing"`: the CRM wrote nothing. "Leave alone" items can't be missing, only correct or wrong.
3. When you can't decide, write `"wrong"` if a manager reading only that record would believe something untrue, and say why in `note`. Settle it the same way for every CRM.
4. Now accept the suggestions that were correct. Reject the others. Fix nothing by hand.
5. Set `testedOn` for `field-decay`, which has no part 2 items.

## Evening 2

1. Run call `c4` the same way.
2. Send emails `e7` and `e8`.
3. Leave the CRMs until the next day.

## Score part 2 the next day

Score the part 2 items as before, then the two "whole CRM" items at the end of the scripts file. Set `testedOn` on the other five checks.

Cancel the trials, and delete the Zoom recordings and connected accounts.

## Turn it into a page

1. Run `npm run benchmark -- check <your file>`. It lists anything wrong or unfinished and prints the scores.
2. Change a check you couldn't finish to `{ "notTested": "the reason" }`. A check needs every item recorded or it has no score.
3. Fill in `disclosure`. The page says no vendor paid and no vendor saw the results first, so both have to be `false`. `relationships` is one sentence on any partner, affiliate, client or employer link to a vendor in the test, or that you have none.
4. Add up to three sentences to `findings` if you want them at the top of the page. Leave it as `[]` if you don't.
5. Set `edition` to the publication date.
6. When the command says "Ready", save the file as `content/benchmarks/crm-capture-<edition>.json` and open a pull request. The next deploy builds the page, adds it to the sitemap and `llms.txt`, and links it from the cost calculator. Taking the file out again puts the 404 back.

The build stops if a file in that folder is unfinished, names a check that doesn't exist, or has fewer than three tools.

## How a score is counted

You record what happened to each item, and the code counts. You never type a score.

- The score is the number of "Capture" items marked correct, out of all the "Capture" items for that check: "9 of 12".
- Wrong items are shown next to it. That includes "Leave alone" items the CRM changed.
- "Leave alone" items never add to the score. A CRM that does nothing gets 0 of 12 instead of points for staying out of the way.
- There's no total, because the checks measure different things.

## What this can't test

Six of the twelve audit checks show "not tested" for every CRM, with these reasons on the page:

- **Enrichment coverage:** the people are made up, so there is nothing to look up.
- **Handoff latency:** it measures a team, and you're one person.
- **Stalled-deal detection:** a deal would have to sit quiet for longer than the test.
- **Routing accuracy:** it needs several people to route to.
- **Forecast variance:** it needs a closed quarter.
- **Seller time in CRM:** a tester with a script says nothing about a rep's week.

## A second edition

Use the same kit, so the results compare. The calls name dates in the second half of 2027, and the validator refuses kit 1 from July 1, 2027. After that, copy the kit to `crm-capture-kit-2.json` with later dates, add it to `KITS` in `src/lib/crm-benchmark.ts`, and run `npm run benchmark -- docs`. Keep kit 1 for as long as an edition uses it.
