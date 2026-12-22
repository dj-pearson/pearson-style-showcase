---
slug: call-notes-to-hubspot-deal-fields
title: Call notes to HubSpot deal fields, with a branch for "not sure"
excerpt: An n8n workflow that reads a rep's call notes, fills in next step, amount and close date only where the notes say so, and sends the rep a task for everything else.
tags: [CRM Automation, HubSpot, n8n, Sales Automation]
author: Dan Pearson
read_time: 6 min read
published: false
published_at: 2026-12-22
seo_title: Call Notes to HubSpot Deal Fields in n8n
seo_description: A free n8n workflow that turns call notes into HubSpot next step, amount and close date, leaves a field blank when the notes are unclear, and asks the rep instead.
seo_keywords:
  [call notes to HubSpot, n8n HubSpot workflow, CRM data capture automation, AI call notes CRM]
ctaKind: scorecard
crm: HubSpot
tool: n8n
rung: 2
provenance: reference-build
time_saved: No figure. Nobody has timed this build in use.
time_saved_basis: unmeasured
export: call-notes-to-hubspot.n8n.json
---

A rep finishes a call and types four lines of notes. The next step, the amount and the date are in there somewhere. The deal record gets none of it, because copying them across is a separate job.

This workflow does the copying. The part worth stealing is what it does when it isn't sure: it writes nothing and asks. A wrong close date looks exactly like a right one on a forecast, while a blank one is visible.

## What it does

1. **Call notes arrive.** Something posts a deal id and the notes to a webhook. That can be a form, a call recorder or another workflow.
2. **Read the deal.** It fetches the three fields it may write, so it knows which are empty.
3. **Pull fields from the notes.** Claude returns a value for each field and the exact words it came from, or an empty string.
4. **Keep what the notes support.** A short script checks every value against the notes.
5. **Write or ask.** Supported values go on the deal. Everything else goes into one HubSpot task for the deal's owner.

## The check in step 4

The model proposes and the script decides. A value is written only when all of this is true:

- The quote is in the notes, word for word. An invented quote stops here.
- No sentence that says it denies it or leaves it open. "They won't sign on January 29th" and "if the lawyer is happy, we sign January 29th" both go to the rep. The script reads the whole sentence, not just the words the model quoted.
- For an amount, the number is in the quote. "Around $12.5k" supports 12500.
- The amount is a single total. A range, a limit, a discount, a price per seat or per month, or two sums in one sentence all go to the rep.
- For a close date, the notes name the month and the day, and say it's that day. "After January 29th" goes to the rep. "End of next month" doesn't, so the rep is asked.
- The date has the right year. If the notes give one, it has to match. If they don't, only the next such date after today is accepted. A past date is never written.
- The field on the deal is empty. If it already holds something different, the rep is asked which is right.

The doubt check is a word list ("not", "won't", "if", "unless", "might", "or" and dozens more), and it is wide on purpose. It will sometimes ask about a sentence that was perfectly clear. That costs the rep a few seconds; a wrong date on the forecast costs more.

Next step has no value to interpret. The rep's own sentence is what gets written.

Here is one run. The deal had no next step, no amount, and a close date of 31 December. The notes, and the model's answers, were made up for the test:

> Good call. They're keen, budget is around $12.5k. I'll send the security pack by Thursday. Wants to sign end of next month.

| Field      | Result                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------- |
| Next step  | Written: "I'll send the security pack by Thursday"                                        |
| Amount     | Written: 12500                                                                            |
| Close date | Not written. The task says: not clear enough to write. The notes say "end of next month". |

## Expect a lot of close date questions

HubSpot [sets a close date itself](https://knowledge.hubspot.com/properties/hubspots-default-deal-properties) when a deal is created in an open stage without one, by default the last day of the month. So the field is rarely empty, and this workflow never overwrites a field that isn't. It asks.

If your team never touches that default, you could treat it as blank. Change that in the script on purpose, after you've looked at how many deals carry a date nobody chose.

## Setting it up

1. In n8n, import the JSON file as a new workflow.
2. Create a Header Auth credential for **Call notes arrive**. Without one, anyone who finds the address can write to your deals.
3. Create a HubSpot Service Key credential and select it on the three HubSpot nodes. It needs the scopes `crm.objects.deals.read`, `crm.objects.deals.write` and `crm.objects.contacts.write`; the last is the one HubSpot [lists for creating tasks](https://developers.hubspot.com/docs/api-reference/latest/crm/activities/tasks/guide).
4. Create an Anthropic credential on the **Claude** node and choose a model. Another chat model node will fit in its place.
5. In HubSpot's property settings, check the internal names `hs_next_step`, `amount` and `closedate`. If your team uses a custom field, change the name in **Read the deal** and in the script.
6. In the workflow's settings, set the time zone your team works in. It decides what "today" is.
7. Post a test note to a deal you don't mind changing, and read the output of **Keep what the notes support** before you turn the workflow on.

The file holds no credentials. That's a habit to copy if you share your own: n8n [says its exports](https://docs.n8n.io/build/manage-workflows/export-and-import) include credential names and ids, and can include authentication headers pasted into an HTTP node.

## What it won't catch

- **A true quote about the wrong thing.** "They paid $40k for the last system" has a number and is in the notes. The model is supposed to skip it. The script can't tell.
- **A change of mind in a different sentence.** "Budget is $12,500. That fell through on Friday." The second sentence doesn't repeat the number, so the script never connects the two.
- **Doubt the word list doesn't know.** "Sign January 29th, pigs permitting" would be written.
- **Old notes.** "Today" is the day the notes arrive, not the day of the call. Post them the same day.
- **The wrong deal.** The workflow trusts the deal id it is given. Matching a call to a deal is a separate problem.
- **The same notes twice.** A second post writes nothing new to the filled fields, but it can create a second task.
- **Your data policy.** The full notes go to the model provider. Check that your customers' contracts allow it.

## What has been tested

The file was imported into n8n 2.35.7 and run twice on 22 December 2026 against local stand-ins for HubSpot and Claude. The first run gave the result in the table above. The second sent "They won't sign on January 29th. We did not agree $12,500." with a stand-in model that returned both values anyway, dated 2024. Nothing was written, and the task asked about both. The checks for ranges, rates and "after January 29th" were added after those two runs and tested by running the script on its own, outside n8n. The workflow has not run against a live HubSpot account, and no sales team has used it. The HubSpot calls follow the [2026-09 API documentation](https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide).

There is no time-saved figure for the same reason. To get your own, take ten recent calls and count how many left all three fields correct a day later. Run this for two weeks and count again. That measures whether the record improved, which matters more than minutes.

## Where it sits on the Ladder

This is rung 2 of the [Pipeline Automation Ladder](/ai-crm-automation), assisted capture: the machine fills in the record and a person settles the doubtful parts. Routing, scoring and forecasting sit on the rungs above, and they read these same three fields.
