---
title: 'Before You Cancel HubSpot AI, Count the Calls It Never Heard'
slug: hubspot-ai-switched-off-call-notes
category: CRM
ctaKind: calculator
tags: ['CRM', 'CRM Automation', 'HubSpot', 'Call Logging', 'AI Agents']
target_keyword: HubSpot smart data capture
seo_title: 'HubSpot AI Not Useful? Check Call Capture Before You Cancel'
seo_description: 'HubSpot smart data capture needs recordings over 60 seconds with two speakers, and custom properties cost credits per transcript. How to tell whether the AI is weak or simply starved, with a worked credit budget.'
seo_keywords: ['HubSpot AI', 'HubSpot Notetaker', 'HubSpot smart data capture', 'HubSpot credits']
excerpt: 'Teams switch HubSpot AI off after a few weeks because the summaries and suggestions look thin. Often it was working from a third of the conversations. Measure what it heard before you decide what it is worth.'
read_time: '4 min read'
featured: false
published: false
published_at: 2026-12-22
author: Dan Pearson
---

**If your team has given up on HubSpot's AI, you may be judging it on the few calls it happened to hear.** Before you cancel anything, find out what share that was. It takes an afternoon, and a low number changes what you should do next.

## The six-week pattern

"The AI add-on that got switched off" is one of the five failure modes on [my CRM page](/ai-crm-automation). See if it sounds like your team. You paid for the AI tier, used it for six weeks, and quietly stopped. Nobody held a meeting about it. The deal suggestions were vague, somebody spotted a summary that was wrong, and everyone went back to typing.

If so, I'd check the inputs before blaming the model. Summarisation and scoring need dense, recent, structured history. On sparse records they produce plausible nonsense, and one piece of plausible nonsense in front of a sales manager is enough to end a rollout. In HubSpot, "sparse" usually means the calls aren't there.

## What has to be true before HubSpot can suggest anything

HubSpot's Notetaker joins Google Meet, Teams and Zoom calls, transcribes them and can propose property updates through a setting called smart data capture. Its documentation lists conditions that are easy to miss:

- For smart data capture, [the recording must run at least 60 seconds and have at least two speakers](https://knowledge.hubspot.com/meetings-tool/record-and-take-notes-in-meetings-with-meeting-notetaker).
- The rep needs a connected calendar and an assigned seat: a Core seat on Starter, a Sales or Service seat on Professional and Enterprise.
- On Zoom, the host must have local recording turned on. On Google Meet, the host has to admit the bot, or the meeting has to let people join before the host.
- It leaves if it waits more than five minutes to be admitted.
- From April 2027, Starter accounts lose auto-join and get five notetaker transcripts per assigned seat per month before credits apply.

Every one of those is a way for a call to be missing from the record. And a call on a rep's own mobile, outside HubSpot, isn't covered by any of them.

## The check: call and meeting logging

Here's the audit question, call and meeting logging: what share of customer conversations end up in the CRM without a human typing them in? For HubSpot, do it like this.

Pick three reps and last week. Open their calendars and count external meetings. Ask each for their phone's call log and count customer calls over two minutes. That total is the bottom of the fraction. Then count the recordings with a transcript in HubSpot for the same people and days. That's the top.

An illustrative rep: 11 external meetings and 14 calls make 25 conversations. HubSpot has transcripts for 8. That's 32%. If your number looks like this, you haven't tested HubSpot's AI. You've tested it on a third of the evidence.

Fix the one meeting type your team has most. Usually that's the discovery call, and usually the fix is dull: the calendar isn't connected, or the bot is stuck in a waiting room because the prospect is hosting.

## Rung 2 is where this feature belongs

Smart data capture is rung 2, assisted capture. AI writes the notes, proposes the stage change from the actual conversation, and a human confirms. HubSpot lets you choose per property whether a suggestion is applied automatically or waits for review. Call outcome and meeting outcome are set to automatic by default.

I'd leave those two and put everything else on review for the first month. Watch which suggestions reps accept without editing. If next step is accepted nine times in ten, automate it. If amount is wrong one time in three, it stays on review for good, and you've learned something about how your reps talk about money.

Teams skip this rung because reviewing suggestions feels like more work than typing. For the first week it is. Give the review to the rep straight after the call, while they still remember, and keep it under five properties.

## Keep the credit bill in view

Standard properties are free to update this way. Custom ones aren't. HubSpot runs its Data Agent once per custom property per transcript, and [its catalog lists the Data Agent at 10 credits](https://legal.hubspot.com/hubspot-product-and-services-catalog), with extra credits at $10 per 1,000.

An illustrative month: ten reps, 48 transcripts each, five custom properties. That's 480 transcripts x 5 properties x 10 credits = 24,000 credits. Sales Hub Professional includes 3,000. The other 21,000 would cost $210 at list price.

Cut it to two custom properties and the same illustrative month uses 9,600 credits, which is $66 over the allowance. Buying more isn't a one-off, either: HubSpot sells packs that raise your monthly limit for the rest of the contract term. So decide which properties change what somebody does. The rest can stay in the summary, where they're free to read.

Watch the limit as well. HubSpot's catalog says features that use credits pause when you run out, unless you've chosen to buy more. A pause on the 19th of the month looks exactly like an AI that stopped working.

## When cancelling is right

Cancel if you've got coverage above roughly 80%, a month of data, and reps still reject most suggestions. That's a fair test, and it failed. Also cancel if nobody will own the review step. Below that coverage, spend the next month on capture and leave the AI question until afterwards.

## Frequently asked questions

**Why is HubSpot not suggesting property updates after a call?**
Check that the recording is over 60 seconds with two or more speakers, that smart data capture is on, and that the property is selected in its settings. If a custom property is involved, check your credit balance.

**Does HubSpot Notetaker use credits?**
Updating standard properties doesn't. Custom properties do, once per property per transcript. From April 2027, Starter accounts will also need credits for transcripts beyond the monthly limit.

## Sources

- [Record and take notes with Notetaker, HubSpot](https://knowledge.hubspot.com/meetings-tool/record-and-take-notes-in-meetings-with-meeting-notetaker), read 2026-12-22
- [Product and services catalog, HubSpot](https://legal.hubspot.com/hubspot-product-and-services-catalog), read 2026-12-22
- [Sales Hub pricing, HubSpot](https://www.hubspot.com/pricing/sales), read 2026-12-22

---

_Related: [HubSpot Breeze vs Salesforce Agentforce](/news/hubspot-breeze-vs-salesforce-agentforce) and [automating call logging](/news/automating-call-logging-and-note-capture)._
