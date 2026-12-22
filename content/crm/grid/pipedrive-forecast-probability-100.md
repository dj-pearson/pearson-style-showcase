---
title: 'Pipedrive Assumes Every Deal Will Close Until You Tell It Otherwise'
slug: pipedrive-forecast-probability-100
category: CRM
ctaKind: calculator
tags: ['CRM', 'CRM Automation', 'Pipedrive', 'Forecasting']
target_keyword: Pipedrive forecast probability
seo_title: 'Pipedrive Forecast Wrong? Check Your Stage Probabilities'
seo_description: 'Pipedrive stage probability defaults to 100%, so an untouched pipeline forecasts every open deal at full value. How to set honest probabilities, clean the expected close dates and track forecast variance each quarter.'
seo_keywords:
  ['Pipedrive forecast', 'Pipedrive probability', 'weighted pipeline', 'forecast variance']
excerpt: 'Pipedrive sets stage probability to 100% unless you change it. Leave it there and the weighted forecast equals the whole pipeline. Set it from your own history, fix the close dates, and keep score every quarter.'
read_time: '4 min read'
featured: false
published: false
published_at: 2026-12-22
author: Dan Pearson
---

**Out of the box, Pipedrive's weighted forecast isn't weighted.** Stage probability is [set to 100% for each stage unless someone adjusts it](https://support.pipedrive.com/en/article/probability-in-pipedrive). A first call and a signed contract count the same.

If your forecast has always seemed cheerful, open the pipeline settings and look at that number before you do anything else.

## What the default does to a forecast

An illustrative pipeline, with every deal worth $50,000:

| Stage       | Deals | Full value | At an example probability | Weighted |
| ----------- | ----- | ---------- | ------------------------- | -------- |
| Qualified   | 10    | $500,000   | 20%                       | $100,000 |
| Proposal    | 6     | $300,000   | 50%                       | $150,000 |
| Negotiation | 2     | $100,000   | 80%                       | $80,000  |
| Total       | 18    | $900,000   |                           | $330,000 |

At the default, the weighted total for these illustrative deals is $900,000. With probabilities set, it's $330,000. Same deals, same day.

There's an override to know about too. A probability set on an individual deal always beats the stage's. Reps who are asked for a number tend to give a hopeful one, so check how many deals carry their own probability before you trust the stage figures.

## Set the numbers from your own history

Don't copy percentages from a blog, including the ones in that table. Take the last 12 months of closed deals. For each stage, count how many deals ever entered it and how many of those were won. Divide. If 40 deals reached Proposal and 14 were won, Proposal is 35%.

With fewer than about 20 deals in a stage, round to the nearest ten and admit it's rough. Revisit it twice a year.

## The dates are the other half

Pipedrive's forecast view puts each open deal in a column by [expected close date, and won deals by the date they were won](https://support.pipedrive.com/en/article/the-forecast-view-revenue-projection). So a stale date moves money into the wrong month even when the probability is perfect.

The view also lets you drag a deal from one column to another, which rewrites its expected close date. It's handy, and it's how a quarter gets tidied up in a meeting. Somebody drags four deals from March to April, the picture improves, and no customer was consulted. Agree a rule: a close date moves when a buyer says something, and the note says what.

One more trap for people using the reports instead. Pipedrive's [revenue forecast report leaves out lost deals](https://support.pipedrive.com/en/article/insights-reports-revenue-forecast). That's reasonable for a forecast. It also means the report can't show you how wrong the last one was.

## Forecast variance is the score

Forecast variance asks how far apart the committed forecast and the closed number are, quarter over quarter. Pipedrive won't keep this for you unless you save it, because the forecast view shows today's state and last quarter's opinion is gone.

On the first day of the quarter, export the open deals with value, stage, probability and expected close date. Save the file with the date in its name. On the last day, compare it deal by deal with what closed. Sort the misses into four piles:

- lost, and you thought it'd close
- slipped to a later quarter
- closed at a different amount
- closed, and wasn't in the forecast at all

The biggest pile tells you where to look. Slips point at close dates nobody confirmed. The last pile, wins that came from nowhere, points at deals entered in Pipedrive the week they signed. Look for the cause in how the data got in before you touch the forecast model.

Do this for two quarters before you buy forecasting software. You'll have a number for it to beat.

## Why this ends in the dashboard that nobody trusts

The dashboard that nobody trusts is a beautiful pipeline view that leadership double-checks by asking reps to confirm every number before the board call. A Pipedrive account at 100% gets there in one quarter. In the illustrative pipeline above, the forecast says $900,000, the quarter closes at $280,000, and from then on the owner keeps a private spreadsheet.

The spreadsheet is the thing to watch for. While it exists, nobody has a reason to keep Pipedrive accurate, so it gets less accurate, and the spreadsheet gets more necessary. Reporting was automated on top of manual capture, and the visualisation got better while the underlying data did not.

## This is a rung 0 problem

People reach for AI forecasting here. I'd say you're on rung 0, Manual, and it's better to know it. On rung 0 the CRM is a reporting obligation: reps update it on Friday afternoon, from memory, in a hurry. The data is fiction, and any AI built on top of it will confidently amplify that fiction.

Correct probabilities won't lift a Pipedrive account off rung 0. They'll make the arithmetic honest, which takes an hour and is worth doing today. Getting off it means that close dates and stages come from calls and emails, so the forecast stops depending on Friday. Set the probabilities this afternoon, save the first snapshot, and start on the second part with whichever pile turned out biggest.

## Frequently asked questions

**What is the default deal probability in Pipedrive?**
Stage probability is 100% by default. If nobody has set a stage or deal probability, the weighted value of a deal is its full value.

**Which wins, deal probability or stage probability?**
Deal probability. Pipedrive says it's always prioritised over the stage's.

**Which date does the Pipedrive forecast use?**
Expected close date for open deals and won date for won deals. You can choose a custom date field instead, such as a delivery date.

## Sources

- [Probability in Pipedrive](https://support.pipedrive.com/en/article/probability-in-pipedrive), read 2026-12-22
- [The forecast view, Pipedrive](https://support.pipedrive.com/en/article/the-forecast-view-revenue-projection), read 2026-12-22
- [Insights: deal revenue forecast, Pipedrive](https://support.pipedrive.com/en/article/insights-reports-revenue-forecast), read 2026-12-22

---

_Related: [the Pipeline Automation Ladder](/news/pipeline-automation-ladder), and [the 12-point audit](/ai-crm-automation)._
