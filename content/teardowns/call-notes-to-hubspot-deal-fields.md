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
- For an amount, the number is in the quote. "Around $12.5k" supports 12500.
- For a close date, the quote names the month and the day. "End of next month" doesn't, so the rep is asked.
- The field on the deal is empty. If it already holds something different, the rep is asked which is right.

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
6. Post a test note to a deal you don't mind changing, and read the output of **Keep what the notes support** before you turn the workflow on.

The file holds no credentials. That's a habit to copy if you share your own: n8n [says its exports](https://docs.n8n.io/build/manage-workflows/export-and-import) include credential names and ids, and can include authentication headers pasted into an HTTP node.

## What it won't catch

- **A true quote about the wrong thing.** "They paid $40k for the last system" has a number and is in the notes. The model is supposed to skip it. The script can't tell.
- **The wrong deal.** The workflow trusts the deal id it is given. Matching a call to a deal is a separate problem.
- **The same notes twice.** A second post writes nothing new to the filled fields, but it can create a second task.
- **Your data policy.** The full notes go to the model provider. Check that your customers' contracts allow it.

## What has been tested

The file was imported into n8n 2.35.7 and run on 22 December 2026 against local stand-ins for HubSpot and Claude, which gave the result in the table above. It has not run against a live HubSpot account, and no sales team has used it. The HubSpot calls follow the [2026-09 API documentation](https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide).

There is no time-saved figure for the same reason. To get your own, take ten recent calls and count how many left all three fields correct a day later. Run this for two weeks and count again. That measures whether the record improved, which matters more than minutes.

## Where it sits on the Ladder

This is rung 2 of the [Pipeline Automation Ladder](/ai-crm-automation), assisted capture: the machine fills in the record and a person settles the doubtful parts. Routing, scoring and forecasting sit on the rungs above, and they read these same three fields.
