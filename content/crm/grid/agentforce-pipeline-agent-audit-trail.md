---
title: 'Agentforce Can Move Your Deal Stages. Decide Who Checks First'
slug: agentforce-pipeline-agent-audit-trail
category: CRM
ctaKind: book-audit
tags: ['CRM', 'CRM Automation', 'Salesforce', 'Agentforce', 'AI Agents']
target_keyword: Agentforce Pipeline Management
seo_title: 'Agentforce Pipeline Management: Autopilot, Logs and Review'
seo_description: 'Agentforce Pipeline Management can suggest opportunity updates or make them itself. How the autopilot switch works, what field history and session tracing record, and a weekly review to set up before you turn it on.'
seo_keywords:
  [
    'Agentforce Pipeline Management',
    'Agentforce autopilot',
    'Agentforce audit trail',
    'Salesforce AI agent',
  ]
excerpt: 'One Salesforce setting separates an agent that suggests a stage change from one that makes it. Before you flip it, make sure you could explain any change it makes, to a person who disagrees, a month later.'
read_time: '5 min read'
featured: false
published: false
published_at: 2026-12-22
author: Dan Pearson
---

**Salesforce ships a pipeline agent with a switch. Off, it suggests changes to an opportunity and a seller approves them. On, it makes the changes.** Everything worth arguing about is in the space between those two positions.

I'll say where I stand: most teams should run it with the switch off for a quarter, and some should never turn it on.

## What the agent reads and writes

Agentforce Pipeline Management looks at notes, captured email and recorded calls, and proposes updates to opportunity fields such as Next Step and Stage. Salesforce's setup guide lists the parts: Einstein Activity Capture so it can use email, Einstein Conversation Insights so it can use calls, and [Autopilot to let it update opportunity fields on a user's behalf](https://help.salesforce.com/s/articleView?id=sales.pipeline_mgmt_setup_parent.htm&type=5). Turn Autopilot off and users get suggestions to review.

(The guide I read is for orgs that turned the feature on before September 2026. Salesforce has a separate one for later setups, so check the labels in yours.)

One sentence in that guide deserves more attention than it gets. The agent uses your opportunity stage descriptions to decide which stage to suggest. Go and read yours. In a lot of orgs the description of "Negotiation" is blank, or says "Negotiation." The agent will do its best with that.

## Stage-change provenance, before and after an agent

Stage-change provenance is an old audit question: when a deal moves stage, can you tell what actually happened to justify it? With human sellers the honest answer is often "Priya thought it felt right," and you can go and ask Priya. With an agent there's nobody to ask, so the record has to answer.

Write down what has to happen before a deal enters each stage, in a sentence that a stranger could apply. "Proposal: a priced document has been sent to someone who can sign." Put those sentences in the stage descriptions. You've now improved the agent's input and your own forecast with one hour's work, and you've written the standard you'll check it against.

Then ask that every change carry its evidence. A stage in Salesforce that moved because of a call or an email should lead you to it, and if AI proposed the move, to the person who confirmed it. When you review the agent's suggestions, that's the thing to judge: does the source support the move?

## Rung 3 on whose evidence?

An agent that updates records by itself is rung 3, agentic execution. A human supervises. The rung below it is the one where AI proposes and a person confirms, and Salesforce has put both in one product with a toggle between them. That makes the climb look like a setting. It's a change in who is accountable.

Deployed on bad data, agents do the wrong thing quickly and at scale. A Salesforce org where half the calls aren't recorded will have an agent that's certain about the half it can see. It might push a deal forward on a friendly email, having missed the phone call where the budget was cut.

## The agent with no supervision surface

The agent with no supervision surface is updating records, and nobody can review what it did or why. Salesforce gives you more to work with here than most vendors do, provided you switch it on.

**Pipeline Inspection** has an Agent Activity column. Salesforce's [training module](https://trailhead.salesforce.com/content/learn/modules/build-an-agent-to-manage-your-pipeline/test-your-agent) shows it marking where a stage or next step was updated, with a Review link for the details. This is the everyday view, for managers.

**Field history** on Stage, Amount, Close Date and Next Step gives you old value, new value, time and user. It only starts recording from the day you enable it. There's a trap: Salesforce says changes made by a Flow, Process Builder or Apex trigger to an object the current user can't edit [aren't tracked](https://help.salesforce.com/s/articleView?id=xcloud.tracking_field_history.htm&type=5). Make a test change with the agent and confirm it appears before you count on it.

**Agentforce Session Tracing** stores the detail of agent sessions in Data 360. The documentation says [it's off by default, except in orgs with a single dataspace, and that storage above your allocation uses credits](https://help.salesforce.com/s/articleView?id=ai.generative_ai_session_trace.htm&type=5). It's the one you'll want when somebody asks why, three weeks later. Turn it on before you need it, because it won't fill in the past.

## The weekly review, in fifteen minutes

Put a name on this and a time in the calendar. If no one will take it, leave Autopilot off.

1. Take 15 changes at random: ten the agent made or had accepted, five it proposed and a seller rejected.
2. For each, open the source and ask whether it meets the written stage definition.
3. Record right, wrong or can't tell. "Can't tell" counts against the agent.
4. If wrong and can't-tell together reach three in the ten, go back to suggestions.

Three in ten is my line, chosen because a forecast can't absorb more than that. Choose yours before you see the results.

The five rejected ones earn their place. If sellers keep rejecting good suggestions, you've a coaching problem. If they accept everything in two seconds, the approval step is decoration, and Autopilot would change nothing except your ability to blame someone.

## What I'd let it do alone, eventually

Next Step, first. A wrong one is visible to the seller within a day and costs a sentence. Stage comes later, and only forward moves with a document behind them. Close date and amount stay with a person. Those two are the forecast, and a board member will ask who changed them.

## Frequently asked questions

**Can Agentforce change opportunity stages without approval?**
Yes, when Autopilot is on for Pipeline Management. With it off, the agent proposes updates and a user reviews them.

**Is Agentforce activity logged by default?**
Not all of it. Salesforce says session tracing is off by default unless the org has only one dataspace, and field history starts when you enable it for a field. Check both before you go live.

## Sources

- [Set up Agentforce Pipeline Management, Salesforce](https://help.salesforce.com/s/articleView?id=sales.pipeline_mgmt_setup_parent.htm&type=5), read 2026-12-22
- [Test your pipeline management agent, Trailhead](https://trailhead.salesforce.com/content/learn/modules/build-an-agent-to-manage-your-pipeline/test-your-agent), read 2026-12-22
- [Agentforce Session Tracing, Salesforce](https://help.salesforce.com/s/articleView?id=ai.generative_ai_session_trace.htm&type=5), read 2026-12-22
- [Field history tracking, Salesforce](https://help.salesforce.com/s/articleView?id=xcloud.tracking_field_history.htm&type=5), read 2026-12-22

---

_Related: [what works in agentic CRM today](/news/agentic-crm-what-actually-works)._
