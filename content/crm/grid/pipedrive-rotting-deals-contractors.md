---
title: 'Why Pipedrive Says a Dead Bid Is Healthy'
slug: pipedrive-rotting-deals-contractors
category: CRM
ctaKind: scorecard
tags: ['CRM', 'CRM Automation', 'Construction', 'Pipedrive']
target_keyword: Pipedrive rotting deals
seo_title: 'Pipedrive Rotting Deals: Why Dead Bids Look Healthy'
seo_description: 'Pipedrive resets its rotting timer when an email arrives, so an addendum from a GC can keep a dead bid looking healthy. How contractors can detect stalled bids in Pipedrive with one date field and one automation.'
seo_keywords:
  ['Pipedrive rotting deals', 'Pipedrive for contractors', 'stalled bids', 'Pipedrive automation']
excerpt: 'The red tile in Pipedrive measures days since anything touched the deal. An addendum notice counts. For a contractor waiting on an award, that means a bid nobody has discussed in two months can look active. Measure the last real conversation instead.'
read_time: '4 min read'
featured: false
published: false
published_at: 2026-12-22
author: Dan Pearson
---

**Pipedrive's Rotting feature tells you when a deal hasn't been touched. A contractor needs to know when a bid hasn't been talked about, and those are different clocks.** The gap between them is where a $300,000 proposal goes quiet for two months while its tile stays white. (That figure is illustrative. The mechanism isn't.)

## What resets the timer

You set a "Rotting in (days)" number on each stage, and a deal that goes that long without an update turns red. The update is the catch. Pipedrive's help page says the period runs from the deal's last updated time, and [the things that count include receiving an email linked to the deal, archiving one, or deleting one](https://support.pipedrive.com/en/article/the-rotting-feature). It also warns that some of these resets may not be visible in the changelog, so a deal can look untouched while its timer has restarted.

Now think about what lands in an estimator's inbox after bid day. Addendum 4. A revised drawing set. A notice that the award has slipped two weeks. An automated plan-room message to every bidder. If those emails are linked to the deal, each one resets the count, and none of them is a sign that the GC is still considering you.

The opposite error exists too. The feature ignores future activities, so a bid with a follow-up properly booked for the award date next month still turns red. After a few of those, people stop looking at the colour.

## Stalled-deal detection for a bid that's outstanding

Stalled-deal detection has one job: notice a deal going quiet before the forecast call does. For contractors using Pipedrive, I'd define quiet as "no two-way conversation with someone at the GC who knows the award status." Compare that with how long the stage normally takes, which you can read from your own closed bids.

It takes one custom date field on the deal. Call it "Last real conversation." It moves when somebody at your company has spoken to somebody at theirs, and at no other time. An addendum doesn't move it. A voicemail doesn't either.

Then add one automation. Pipedrive's date triggers can start an automation [a set number of days after a date field, up to 180](https://support.pipedrive.com/en/article/automations-date-triggers), on the Growth plan and above. Have it create a call activity for the estimator who owns the bid. The note should carry the last thing the GC said, because "check on Riverside" is a chore and "Dana said the owner was choosing between two numbers" is a phone call.

Two things to test before you rely on it. The help pages I read don't say whether an automation can stamp today's date into that field when a call is marked done, so try it on a dummy deal; if it can't, the person logging the call fills it in. And imports don't fire event-triggered automations, so bids you load from a spreadsheet need the field populated in the file.

## Rung 1, on purpose

This is rung 1, Rules, and it should stay there. A bid follow-up is a deterministic thing: so many days since a conversation, therefore call. No model is needed to work that out, and a rule has the advantage that anyone can read it.

Rules are brittle, though, and they multiply. A contractor's Pipedrive usually needs different waiting periods for a private negotiated job and a public bid with a fixed award date. Set those as separate pipelines or stages, with their own number of days. Don't solve it with six automations that each carry a list of exceptions, or nobody will be able to say why a record changed.

## How this turns into the workflow thicket

The workflow thicket is the state where nobody will delete an automation because nobody can prove what depends on it. Follow-up reminders are how Pipedrive accounts get there. Somebody adds one for rotting deals. A project manager adds one for submitted bids. The template gallery has one for deals that haven't changed stage. Now the estimator gets three tasks for one bid, closes all three unread, and each closed activity resets the rotting timer. New automation got layered on, and the accumulated rules are now hiding the problem they were added to find.

Two habits prevent it:

1. When you add the date-field rule, turn off every other follow-up reminder on that pipeline the same day.
2. Use the description. Pipedrive gives each automation [a name of up to 120 characters and a description of up to 200](https://support.pipedrive.com/en/article/workflow-automation). That's enough for an owner, a date and one sentence on what breaks if it's switched off.

Should you keep rotting on at all? I would, as a crude backstop, at a number long enough that red means neglected. Forty-five days on "Bid submitted" says something. Seven days says the feature is on.

## Frequently asked questions

**Does receiving an email stop a Pipedrive deal from rotting?**
It resets the count. Pipedrive lists sending, receiving, archiving, unlinking and deleting linked emails among the actions that affect the deal's last updated time.

**Does a scheduled activity stop a deal from rotting?**
No. Pipedrive says the feature disregards the next activity date, so a deal with a call booked for next month can still turn red today.

**What rotting period should a contractor use?**
Take the bids you've won and lost in the last year, find the usual gap between submission and award, and set the number a little past it. There's no figure that works across work types.

## Sources

- [The Rotting feature, Pipedrive](https://support.pipedrive.com/en/article/the-rotting-feature), read 2026-12-22
- [Automations: date triggers, Pipedrive](https://support.pipedrive.com/en/article/automations-date-triggers), read 2026-12-22
- [Automations: first steps, Pipedrive](https://support.pipedrive.com/en/article/workflow-automation), read 2026-12-22
- [Automations: templates, Pipedrive](https://support.pipedrive.com/en/article/workflow-automation-templates), read 2026-12-22

---

_Related: [CRM automation for construction companies](/news/crm-automation-for-construction-companies) and [the Pipeline Automation Ladder](/news/pipeline-automation-ladder)._
