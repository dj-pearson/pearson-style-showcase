---
title: 'Salesforce Can Forget Investor Emails After Six Months. Check One Setting'
slug: salesforce-email-history-commercial-real-estate
category: CRM
ctaKind: book-audit
tags: ['CRM', 'CRM Automation', 'Commercial Real Estate', 'Salesforce']
target_keyword: Einstein Activity Capture retention
seo_title: 'Salesforce Email Sync for Commercial Real Estate Brokers'
seo_description: 'Einstein Activity Capture keeps email for six months by default on standard licences unless it is synced as Salesforce records. In commercial real estate, where an investor may go quiet for two years, that erases the relationship history.'
seo_keywords:
  [
    'Salesforce commercial real estate',
    'Einstein Activity Capture retention',
    'CRE CRM',
    'Salesforce email sync',
  ]
excerpt: 'Commercial real estate deals turn on what an investor told you two years ago. With one setting off, Salesforce keeps captured email for six months on standard licences. Turn on the setting, then fix the matching that sends investor email to no deal at all.'
read_time: '4 min read'
featured: false
published: false
published_at: 2026-12-22
author: Dan Pearson
---

**Commercial real estate runs on a memory measured in years, and Salesforce's default email capture can run on one measured in months.** An investor says in 2024 that she'd look at industrial in the south submarket once her exchange closes. In 2026 the building comes up. If the email has aged out, the only copy is in one broker's mailbox, and he may work across the street by now.

## Where the emails live, and for how long

Einstein Activity Capture connects a broker's Google or Microsoft mailbox and puts email on the record. Whether it lasts depends on a setting called Sync Email as Salesforce Activity.

With it on, [emails are saved as Task and Email Message records in your own Salesforce org](https://help.salesforce.com/s/articleView?id=sales.activity_capture_data_storage_and_usage.htm&type=5). They're ordinary records. They count toward your storage and they stay until you delete them.

With it off, emails sit on a separate Activity Platform with a retention period. Salesforce's documentation gives [six months as the default when nobody has a paid licence for the feature, and 24 months when at least one person does](https://help.salesforce.com/s/articleView?id=sales.aac_data_retention.htm&type=5). Admins can ask Support to change it: up to five years with a paid licence. After the period ends, the activity is deleted.

Ask your admin two questions today. Is Sync Email as Salesforce Activity on? If it isn't, what's our retention period? Assume that turning it on won't bring back what's already been deleted, and treat the date you ask as the date the memory starts.

There's a second deadline. Salesforce is [retiring four older Activity Capture features in Spring '27, February 2027](https://help.salesforce.com/s/articleView?id=005385951&type=1): Activity 360 Reports, the Activities Dashboard, Activity Metrics and Recommended Connections. If a managing broker's Monday report on client contact is built on Activity 360, it will stop returning data.

## Email sync fidelity: right person, wrong deal, no deal

Email sync fidelity asks whether threads are attached to the right deal, or to the wrong contact and no deal at all. Salesforce publishes [its matching order](https://help.salesforce.com/s/articleView?id=sales.eac_email_activity_flow.htm&type=5), and it was plainly designed for companies selling to companies. Run commercial real estate through it:

**The address is matched to a contact, then an account.** If there's no contact, Salesforce compares the email's domain with the website on your accounts. A pension fund passes that test. A family investor writing from a Gmail address on behalf of an LLC does not.

**Then it looks for an opportunity through contact roles first.** The lender's counsel, the property manager and the investor's son-in-law who runs the numbers all write about the deal. Give each one a contact role and their email finds it. Leave the roles blank and Salesforce falls back to the account.

**Old deals are ruled out.** An opportunity is excluded if its close date is more than 60 days before the email. That's sensible for software. In your business a buyer writes about a building he bought 14 months ago because he wants to sell it, and that email will not attach to the deal that explains it.

So keep a short review list: this week's external email that matched no opportunity, or matched one by account only. One coordinator can clear it. The rule for adding a contact role is easy too: if someone has written twice about a deal, they get a role.

## The dashboard that nobody trusts, in a brokerage

A brokerage usually notices this as a reporting problem. The principals have a good-looking coverage view: every investor, last touch, assigned broker. Then someone says "that can't be right, I spoke to them on Thursday," and the room goes back to asking people. It's the dashboard that nobody trusts. The reporting was automated on top of capture that leaks. The visualisation improved and the underlying data did not, since "last touch" in Salesforce is counting only the emails that found a record and haven't expired.

You can test yours in ten minutes. Pick five investors you know well. For each, compare the last contact in Salesforce with the last contact in the broker's own mailbox. If two of the five are off by more than a month, stop using the view for decisions until the matching is fixed.

## What rung 2 adds that syncing doesn't

A synced email is evidence. It isn't yet knowledge, because nobody will read 600 of them when a building comes up. Rung 2, assisted capture, is where AI reads the thread and proposes the three facts a broker would want: asset type, submarket, and the condition attached ("after the exchange closes," "not above a 6 cap"). A person confirms, and it lands in fields on the contact.

The confirm step is worth the seconds here. Investors float things. "We might look at retail" from a man who says that every year isn't a criterion, and the broker knows it. AI doesn't.

Most firms skip this rung because it's unglamorous next to a deal-sourcing agent. In commercial real estate it's also the only thing on the ladder that a competitor can't buy, since the content is your own correspondence. Get the sync setting right first, though. There's nothing to read if it was deleted in month seven.

## Frequently asked questions

**How long does Einstein Activity Capture keep emails?**
If Sync Email as Salesforce Activity is on, emails become Salesforce records and stay until you delete them. If it's off, the documented default is six months with only standard users and 24 months once the org has at least one paid licence.

**Why do investor emails not attach to a deal in Salesforce?**
Usually because the sender has no contact role on the opportunity, writes from a personal address that matches no account website, or is writing more than 60 days after the deal's close date.

## Sources

- [Einstein Activity Capture data retention, Salesforce](https://help.salesforce.com/s/articleView?id=sales.aac_data_retention.htm&type=5), read 2026-12-22
- [Activity Capture data storage and usage, Salesforce](https://help.salesforce.com/s/articleView?id=sales.activity_capture_data_storage_and_usage.htm&type=5), read 2026-12-22
- [How email is matched to records, Salesforce](https://help.salesforce.com/s/articleView?id=sales.eac_email_activity_flow.htm&type=5), read 2026-12-22
- [Retirement of four Einstein Activity Capture features, Salesforce](https://help.salesforce.com/s/articleView?id=005385951&type=1), read 2026-12-22

---

_Related: [CRM automation for real estate teams](/news/crm-automation-for-real-estate-teams), which covers the residential side._
