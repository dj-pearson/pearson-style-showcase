---
title: 'HubSpot Has a Listings Object. Most Agents Are Still Typing Addresses'
slug: hubspot-listings-object-real-estate
category: CRM
ctaKind: book-audit
tags: ['CRM', 'CRM Automation', 'Real Estate', 'HubSpot']
target_keyword: HubSpot listings object
seo_title: 'HubSpot Listings Object for Real Estate Teams'
seo_description: 'HubSpot has a built-in Listings object and association labels. Used together, they let a real estate team fill buyer records from the properties people view, with no extra required fields. Setup, limits and what to skip.'
seo_keywords:
  [
    'HubSpot for real estate',
    'HubSpot listings object',
    'HubSpot association labels',
    'real estate CRM enrichment',
  ]
excerpt: 'Teams add required fields to the contact to find out what a buyer wants, and get "TBD" back. HubSpot can hold the property as its own record and link people to it with a label. The preferences then come from what the buyer did.'
read_time: '4 min read'
featured: false
published: false
published_at: 2026-12-22
author: Dan Pearson
---

**You can learn what a buyer wants by making an agent fill in eleven fields, or by recording which six houses they asked to see. HubSpot is set up for the second, and most real estate teams build the first.** The property details already exist. Typing them onto the person is wasted work.

## The object most real estate accounts never turn on

HubSpot's object list includes Listings, [described as information about a particular property or unit to be bought, sold or rented](https://knowledge.hubspot.com/records/understand-objects). It's off by default. A Super Admin activates it in the data model tool, and HubSpot's page on the object library says that's open to all products and plans.

Once it's on, a listing is a record like a contact or a deal. It has its own properties and can be associated with people. That last part does the work, because HubSpot lets you [label an association](https://knowledge.hubspot.com/object-settings/create-and-use-association-labels). So one contact can be linked to a listing as "Viewed," to another as "Offered on," and to a third as "Owner." You get up to 50 labels per pair of objects, which is about 44 more than you should make. Labels work in segments, reports and workflows, so "everyone who viewed a three-bed in this school district and didn't offer" becomes a list you can call.

One limit to plan for: listings are deduplicated by Record ID only. Load the same house twice from two feeds and you'll have it twice. Add a property for the MLS number, set it to require unique values, and import against that. (HubSpot doesn't support unique-value properties in forms, so don't collect it there.)

## Enrichment coverage means something different here

The enrichment coverage check asks how many records have the fields your routing and scoring depend on. The usual answer in B2B is to buy firmographic data. There's no company size to buy for a couple looking for a second bathroom, so a real estate team has to enrich from behaviour.

List the fields you'd act on first. For a buyer it's a short list: price band, area, bedrooms, timing, and whether they have a house to sell. Then ask where each could come from without an agent typing:

| Field        | Where it can come from                             |
| ------------ | -------------------------------------------------- |
| Price band   | Listings labelled "Viewed," lowest to highest      |
| Area         | Same listings                                      |
| Bedrooms     | Same listings                                      |
| Timing       | The conversation, which means a call or text       |
| Home to sell | The conversation, or an "Owner" label on a listing |

Three of five come free once the showings are linked. Ignore the rest of the wish list. Nobody has ever routed a lead on "preferred countertop."

## The compliance spiral, with lockboxes

This is where teams usually go wrong. The nurture emails are generic, so the broker decides the data is thin, so the broker makes price range, timeline and financing status mandatory on the contact. Agents fill them in from the car. Timeline is "3-6 months" for everybody because it's the middle option. That's the compliance spiral: more required fields were added to force better data, and data quality got worse. Mandatory fields don't create information. They create placeholder text, and your segments then treat the placeholder as fact.

A real estate team has less grip on this than an employer does. Agents are often independent contractors with a perfectly good list on their own phone. Push the obligation too far and they'll simply keep the client out of HubSpot.

My rule for HubSpot contact fields in a brokerage: name, phone, source. If you want anything else, find a way to capture it.

## What rung 2 looks like after a showing

Rung 2 is assisted capture. The showing is booked against the listing, so the association can be made from the calendar. Afterwards the agent leaves a voice note: "The Hendersons liked the yard, hated the stairs, want to be in before August." AI turns that into a proposed timing of "before August," a note on the contact and a "Viewed" label on the listing. The agent taps confirm.

Notice who does what. AI writes the note, enriches the HubSpot contact from an actual conversation and logs the showing. A human confirms. If the agent ignores the prompt you still have the showing itself, which is more than the eleven fields gave you.

I wouldn't let AI infer the sensitive parts. Family plans, health and religion come up in showings, and they have no business in a CRM field, let alone one that drives which listings a person is sent. Tell the tool which fields it may propose and leave everything else in the agent's head.

## Start with twenty houses

Activate the object. Load twenty current listings with an MLS number. Make four labels: Viewed, Offered on, Owner, Not interested. Have two agents link their showings for two weeks. Then look at ten buyer records and ask whether you'd know what to send them. If you would, load the rest, and delete a required field for every one the listings now answer.

## Frequently asked questions

**Is the HubSpot Listings object available on every plan?**
HubSpot's object library page lists activation as available on all products and plans. A Super Admin has to turn it on. Confirm in your own account before you plan a build around it.

**Can HubSpot deduplicate listings by address?**
Not on its own. HubSpot says listings are deduplicated by the Record ID property. Use a custom property that requires unique values, such as the MLS number, when you import.

## Sources

- [Understand objects, HubSpot](https://knowledge.hubspot.com/records/understand-objects), read 2026-12-22
- [Use the object library, HubSpot](https://knowledge.hubspot.com/object-settings/use-the-object-library), read 2026-12-22
- [Create and use association labels, HubSpot](https://knowledge.hubspot.com/object-settings/create-and-use-association-labels), read 2026-12-22
- [Deduplication of records, HubSpot](https://knowledge.hubspot.com/records/deduplication-of-records), read 2026-12-22

---

_Related: [CRM automation for real estate teams](/news/crm-automation-for-real-estate-teams) and [how to get people to use the CRM](/news/get-sales-reps-to-use-the-crm)._
