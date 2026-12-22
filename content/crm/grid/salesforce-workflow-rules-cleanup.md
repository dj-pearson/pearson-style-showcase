---
title: 'Your Salesforce Workflow Rules Still Run. Nobody Will Fix Them'
slug: salesforce-workflow-rules-cleanup
category: CRM
ctaKind: book-audit
tags: ['CRM', 'CRM Automation', 'Salesforce', 'Workflow Automation', 'RevOps']
target_keyword: Salesforce workflow rules cleanup
seo_title: 'Salesforce Workflow Rules Cleanup: Which Automations to Delete'
seo_description: 'Salesforce stopped supporting Workflow Rules and Process Builder on 31 December 2025, though they still run. How to work out which automation changed a record, what field history misses, and what order to delete things in.'
seo_keywords:
  [
    'Salesforce workflow rules',
    'Process Builder end of support',
    'Salesforce automation cleanup',
    'field history tracking',
  ]
excerpt: 'Three generations of automation can be changing the same opportunity. Salesforce no longer fixes bugs in two of them, and its field history can miss changes made by an automation. Before you migrate anything, find out what each one does.'
read_time: '5 min read'
featured: false
published: false
published_at: 2026-12-22
author: Dan Pearson
---

**If your Salesforce org is more than five or six years old, there's a fair chance that a Workflow Rule, a Process Builder process and a Flow are all able to change the same opportunity.** Two of those three have been unsupported since 31 December 2025. They still run.

That last part is why the problem is easy to put off. Salesforce's notice says [active Workflow Rules and Process Builder processes continue to work as before, without customer support or bug fixes](https://help.salesforce.com/s/articleView?id=001096524&type=1). Nothing broke on New Year's Day, so nobody opened the list.

## What a workflow thicket looks like from inside

The workflow thicket is easy to recognise: nobody will delete an automation because nobody can prove what depends on it. In Salesforce it comes with a history lesson. Someone who left in 2019 wrote the workflow rules. A consultant built the processes. The current admin builds flows, and builds them around the old ones, since replacing something you can't explain is how you end up explaining it to the VP of Sales.

So the rules accumulated without ownership or documentation, and each new automation got layered on. The usual advice is to migrate. I think that's the wrong first move. Salesforce has a Migrate to Flow tool, and it will faithfully carry over a rule that should have been deleted in 2021. Convert a thicket and you have a supported thicket.

## Stage-change provenance is the test I'd use

Pick one question and make every automation answer to it. Mine is stage-change provenance: when a deal moves stage, can you tell what actually happened to justify it? Stage is the field with the most automation attached and the one the forecast hangs from.

Take ten opportunities that changed stage last month. For each, open the history and try to name the cause. You'll get one of three answers: a person moved it, an automation moved it, or you can't tell.

The third answer has a specific cause in Salesforce worth knowing about. Field history tracking records the date, the time and who made the change, but it starts only when you switch it on for a field, and standard retention is [18 months, or 24 through the API](https://help.salesforce.com/s/articleView?id=xcloud.tracking_field_history.htm&type=5). The same page has a line that explains a lot of mysteries: if Process Builder, an Apex trigger or a Flow changes an object that the current user doesn't have permission to edit, Salesforce doesn't track that change.

Read it again with your permissions in mind. A rep who can't edit accounts closes a deal, a flow updates the account, and the account's history can show nothing. An empty history doesn't prove that nobody touched the record.

## Rung 1 has an upkeep cost

Everything here is rung 1, Rules, on the ladder. Workflows and assignment rules are deterministic, and they're brittle. The rung's known failure is that rules multiply until nobody can say why a record changed, and no one dares delete one. Salesforce orgs reach it sooner than most because the platform has offered so many ways to write a rule.

Staying on rung 1 with a clean set of rules is respectable. Trying to climb with a dirty one isn't: an AI that proposes stage changes will be fighting a 2018 workflow that sets the stage back, and you'll blame the AI.

## The order I'd do it in

1. **List what's active.** In Setup, open Process Automation, then Workflow Rules, and sort by the Active column. Do the same for Process Builder by Status. Put them in one spreadsheet with your flows, and add three columns: which object, which fields it writes, who owns it.
2. **Sort by field.** Any field written by two or more automations goes to the top. Stage, owner and close date will probably be there.
3. **Name an owner or mark it for deletion.** If nobody claims an automation within two weeks, it's a candidate. Say so in writing, with a date.
4. **Switch off, wait, then delete.** Deactivate one at a time in Salesforce, not ten. Leave it off for a full month-end, since some rules only matter then. If nobody notices, delete it.
5. **Rebuild what's left as flows.** Now use the migration tool, on the handful that earned it. Give each flow a description that says what breaks if it's off.
6. **Turn on field history for stage, amount, close date and owner** before you start, so the next person has something to read.

Step 4 is where these projects die, because deactivating something feels reckless. It's the least reckless thing on the list. A deactivated rule can be switched back on in a minute. An active one that nobody understands is making changes to your pipeline tonight.

Budget the time from your own org: do five rules, time them, multiply. How long one takes depends on how many fields it writes, so somebody else's average won't help.

## What the finished state gives you

You should be able to point to any stage change and name either a person or one flow. Write down what has to happen before a deal enters each stage, and have the change carry the evidence: the call, the signed order, the email. When that's in place, the step to AI-proposed stage changes is a short one, because there's a definition for it to work from.

## Frequently asked questions

**Do Salesforce Workflow Rules still work?**
Yes. Active rules and Process Builder processes keep running. Salesforce stopped offering support and bug fixes for them on 31 December 2025 and recommends moving to Flow.

**Should we migrate every rule to Flow?**
No. Delete the ones nobody claims first. A migration tool copies what a rule does, including the parts you no longer want.

**Why does Salesforce field history not show a change?**
Tracking may have been off for that field, the entry may be past retention, or an automation may have changed something the current user had no permission to edit, which Salesforce says it doesn't track.

## Sources

- [Workflow Rules and Process Builder end of support, Salesforce](https://help.salesforce.com/s/articleView?id=001096524&type=1), read 2026-12-22
- [Field history tracking, Salesforce](https://help.salesforce.com/s/articleView?id=xcloud.tracking_field_history.htm&type=5), read 2026-12-22

---

_Related: [why AI CRM projects fail](/news/why-ai-crm-projects-fail) covers the other four patterns._
