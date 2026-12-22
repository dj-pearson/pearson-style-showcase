---
title: 'Zoho Assignment Rules Skip the Leads Your Agents Type In'
slug: zoho-assignment-rules-real-estate
category: CRM
ctaKind: scorecard
tags: ['CRM', 'CRM Automation', 'Real Estate', 'Zoho']
target_keyword: Zoho CRM assignment rules
seo_title: 'Zoho CRM Assignment Rules for Real Estate Teams'
seo_description: 'Zoho CRM assignment rules run on imports, web forms and API records. They do not run on leads typed in by hand or created by a workflow. What that means for a real estate team, and how to route every lead anyway.'
seo_keywords:
  ['Zoho CRM real estate', 'Zoho assignment rules', 'real estate lead routing', 'Zoho round robin']
excerpt: 'A real estate team sets up round robin in Zoho, tests it with a web form and moves on. Open-house and phone leads never go through it. The rule is working as documented; it just does not see every door a lead comes in by.'
read_time: '4 min read'
featured: false
published: false
published_at: 2026-12-22
author: Dan Pearson
---

**Zoho CRM's assignment rules don't run on every new lead. They run on leads that arrive by import, web form or API, and they ignore the ones a person types in.** For a real estate team, the typed ones are sign calls, open-house visitors and referrals, which come from people who have already met you or your sign.

## Which doors the rule covers

Zoho's documentation says it flatly: [you cannot use assignment rules if you are creating the records manually](https://help.zoho.com/portal/en/kb/crm/automate-business-processes/assignment-rules/articles/set-assignment-rules). Its FAQ adds the second gap: [records created by a workflow rule don't go through them either](https://help.zoho.com/portal/en/kb/crm/faqs/automation/assignment-rules/articles/faqs-assignment). A workflow has its own setting for the owner.

Put a week of real estate leads against that:

| How the lead arrives              | Goes through the assignment rule? |
| --------------------------------- | --------------------------------- |
| Website form                      | Yes                               |
| Portal lead sent in by API        | Yes                               |
| Open-house sheet, imported Monday | Yes, on Monday                    |
| Sign call typed in by the desk    | No                                |
| Seller lead created by a workflow | No                                |

The last two keep whoever created them, or whatever owner the workflow set. Usually that's the office administrator, who now owns eleven buyers.

## Routing accuracy, measured by the reassignments

Routing accuracy is the share of inbound that reaches the right owner on the first attempt. In Zoho the evidence is every time somebody changes the owner in a lead's first few days. For a month, record the reason for every reassignment. A picklist with five options will do: wrong area, wrong price band, agent away, existing client, typed in by the desk.

Then correct the rule or the missing field behind the most frequent one. My guess for a typical brokerage is that "existing client" and "typed in by the desk" beat everything else, and neither is fixed by editing the round robin. It's a guess, and the month of reasons will tell you.

## Three settings that decide who gets the call

**Order.** Zoho checks the rule entries in the order you list them and assigns on the first one that matches. If "Portal lead" sits above "Lakefront over a million," your luxury specialist never sees a lakefront portal lead. Put the narrow entries at the top.

**Availability.** You can have Zoho check whether an agent is online or within shift hours before assigning. The online check means logged in on the web, with up to five minutes' delay. Agents at showings aren't logged in on the web. Turn that on for a real estate team and your busiest agents stop getting leads, which is the reverse of what you wanted. Use shift hours, or neither.

**The default owner.** Anything that matches no entry, or matches an unavailable agent, goes to a default user. Make that a person whose job includes looking at it. Zoho's separate [assignment thresholds](https://help.zoho.com/portal/en/kb/crm/automate-business-processes/assignment-threshold/articles/assignment-threshold) help here: you can cap how many leads an agent gets per day, count the backlog they haven't worked, and set how long an overflow lead waits with the default assignee before it's given to someone anyway.

## Rung 1 is enough for this

Lead routing is rung 1, Rules. Everything about it is deterministic: this postcode, this price, this agent's turn. Zoho offers a "Zia suggested user" option that predicts an owner from past patterns, and I'd leave it alone at first. If your past pattern is that the desk owned everything, that's what it has to learn from.

What rung 1 asks for is that someone can say why a record changed owner. With one assignment rule and a default user you can. The trouble starts when the gaps above get patched one at a time.

## How the patches become a workflow thicket

It goes like this. Sign calls aren't being assigned, so somebody writes a workflow that sets the owner when the source is "Sign call." Seller leads need the listing team, so there's a second one. An agent leaves, and a third moves her leads to her replacement. Zoho runs assignment rules first and then review and approval, while workflow rules fire on their own criteria, so a lead can be assigned correctly and then moved a second later. That's the workflow thicket: nobody will delete an automation because nobody can prove what depends on it. The brokerage has rules that accumulated without ownership or documentation, and a real estate team with high agent turnover grows them faster than most.

The cleaner build has one place that decides. Stop typing leads into Zoho's lead screen. Give the front desk and the open-house tablet a short web form instead: name, phone, address of interest, source. It's faster than the full screen, and because it's a web form, the assignment rule applies. Then delete the owner-setting workflows, one a week, and watch the reassignment reasons to see if anything breaks.

## Frequently asked questions

**Do Zoho assignment rules apply to manually created leads?**
No. Zoho's help page says you cannot use them when creating records manually. They apply to records from imports, web forms and the API.

**Can Zoho CRM do round robin for a real estate team?**
Yes. When you pick several users, roles or groups in a rule entry, Zoho assigns the matching records among them in rotation. Pair it with a threshold if some agents should take fewer.

**What if two entries match the same lead?**
The first one in the list wins. Order the entries from most specific to least.

## Sources

- [Set assignment rules, Zoho CRM](https://help.zoho.com/portal/en/kb/crm/automate-business-processes/assignment-rules/articles/set-assignment-rules), read 2026-12-22
- [Assignment rules FAQ, Zoho CRM](https://help.zoho.com/portal/en/kb/crm/faqs/automation/assignment-rules/articles/faqs-assignment), read 2026-12-22
- [Assignment threshold, Zoho CRM](https://help.zoho.com/portal/en/kb/crm/automate-business-processes/assignment-threshold/articles/assignment-threshold), read 2026-12-22

---

_Related: [CRM automation for real estate teams](/news/crm-automation-for-real-estate-teams) and [the Pipeline Automation Ladder](/news/pipeline-automation-ladder)._
