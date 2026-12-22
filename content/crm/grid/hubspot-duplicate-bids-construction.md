---
title: 'One Project, Three Bids: Duplicates in HubSpot for Contractors'
slug: hubspot-duplicate-bids-construction
category: CRM
ctaKind: book-audit
tags: ['CRM', 'CRM Automation', 'Construction', 'HubSpot']
target_keyword: HubSpot duplicate deals construction
seo_title: 'HubSpot for Contractors: Stop Counting One Project Three Times'
seo_description: 'HubSpot deduplicates contacts by email and companies by domain, but it does not deduplicate deals. For a contractor bidding one project to three GCs, that inflates the pipeline. How to model it and catch the repeats.'
seo_keywords:
  [
    'HubSpot for contractors',
    'HubSpot duplicate deals',
    'construction bid pipeline',
    'HubSpot construction CRM',
  ]
excerpt: 'HubSpot catches a repeated contact or company for you. It does not catch the same construction project arriving from three general contractors, so the pipeline total counts one job three times. The fix is a project key that a person confirms when the invitation is logged.'
read_time: '4 min read'
featured: false
published: false
published_at: 2026-12-22
author: Dan Pearson
---

**HubSpot will stop you creating the same contact twice, and it will let you create the same construction project five times.** For a specialty sub, that second gap is the expensive one. The same job reaches you from every general contractor chasing it, each invitation becomes a deal, and the pipeline total adds them all up.

An illustrative case: you price one electrical scope at $400,000 and send it to three GCs. HubSpot now shows $1.2 million of open pipeline. You can win $400,000 of it, once.

## What HubSpot matches, and what it leaves to you

HubSpot's own documentation is clear about the split. Contacts are matched on email address and companies on domain name, automatically, when someone adds them by hand, submits a form or runs an import. Deals get none of that. You can deduplicate deals by Record ID, or on a custom property set to require unique values, and [both are things you have to set up or supply](https://knowledge.hubspot.com/records/deduplication-of-records).

Two gaps in the company matching matter to a contractor. Companies created through the API aren't matched on domain, so a plan-room or estimating integration can add a second copy of a GC you've worked with for years. And an import row with no email address becomes a new contact every time, which is what happens when an estimator uploads a bid list that only has names and phone numbers.

## Why a unique property alone won't save you

The tempting fix is to make "Project number" unique on the deal and let HubSpot refuse the second one. Don't. The second invitation is a real bid to a different GC, with its own contact, its own terms and its own chance of winning. Block it and somebody will type "24-118 B" to get past the message.

You want three deals and one project. In practice that means:

- A project record that the deals hang off. A custom object suits this, but [HubSpot limits custom objects to Enterprise](https://knowledge.hubspot.com/object-settings/use-the-object-library). A company record named after the job is the cheap version.
- A project key on every deal, filled in at intake. Project name plus city works better than the GC's job number, because each GC has its own.
- A report that counts value once per project key and shows the number of GCs beside it.

The hit rate improves too. "We bid three GCs and the job went to one of them" is one win on one project. Counted per deal, it's a win rate of 33%, and that figure would talk you out of a customer worth keeping.

## The duplicate rate check, in a bid shop

The usual audit question is what percentage of accounts and contacts exist more than once. On a contractor's HubSpot I'd ask the duplicate rate question a second time, about projects: of the open deals, how many share a job with another open deal? Export the open deals, sort by address or project name, and read down the list. It takes under an hour for a few hundred bids and needs no tool.

Start the merge work with the general contractors that have open deals. Those company records decide which contacts, emails and past bids an estimator sees. A GC split across two records, with half the history on each, also hides how often you've bid them and lost.

## The dashboard that nobody trusts starts here

This is a clean example of the dashboard that nobody trusts. The pipeline view is well built and the owner still walks down the hall to ask the chief estimator what's real, because everyone knows the total has the hospital job in it three times. The reporting was automated on top of manual capture, so a better chart gives you the same wrong number in a nicer font. No HubSpot report setting fixes it, because nothing in the data says those three deals are one building.

## Rung 2 is a suggestion, then a click

The right level of automation is rung 2, assisted capture. When an invitation email arrives, AI reads out the project name, address, bid date and GC, then looks for an open project with a similar name or the same address. It proposes a match: "This looks like Mercy Hospital Phase 2, already bid to two GCs. Link it?" The estimator confirms or says no.

Enrichment works the same way: the tool can propose the GC's domain and address for a thin company record in HubSpot, from the invitation's own signature block, and wait for a yes. Teams skip this rung because it's unglamorous, and then wonder why the agent they bought later can't count.

Keep the human there. Phase 2 and Phase 3 of the same hospital look identical to a matching rule, and they're separate contracts. A wrong merge in HubSpot costs more than a missed one, because someone has to untangle the history by hand. Full automation can wait until a few months of confirmed matches show you how often the suggestion was right.

The [construction guide](/news/crm-automation-for-construction-companies) covers the rest of the intake path, including why the bids you decline belong in the record.

## Frequently asked questions

**Can HubSpot automatically deduplicate deals?**
Not the way it does contacts and companies. HubSpot's documentation lists Record ID and custom unique-value properties as the ways to deduplicate deals. A unique-value property blocks a repeat, which is wrong for a contractor who really is bidding one project to several GCs.

**Should each GC get its own deal for the same project?**
Yes. Each is a separate buyer who can say yes or no. Tie the deals together with a shared project record or key, and total the pipeline by project.

## Sources

- [Deduplication of records, HubSpot](https://knowledge.hubspot.com/records/deduplication-of-records), read 2026-12-22
- [Use the object library, HubSpot](https://knowledge.hubspot.com/object-settings/use-the-object-library), read 2026-12-22

---

_Related: [what makes AI CRM projects fail](/news/why-ai-crm-projects-fail), and [the 12-point audit](/ai-crm-automation) this check comes from._
