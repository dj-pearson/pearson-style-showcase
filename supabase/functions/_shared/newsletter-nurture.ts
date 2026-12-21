/**
 * The nurture sequence, declared in one place (LEAP-007): what each email
 * says and how long after confirmed_at it goes out.
 *
 * Facts here come from src/lib/crm-automation.ts and
 * AI_CRM_AUTOMATION_STRATEGY.md, nothing else. When the thesis, the Ladder or
 * the audit's price changes there, change it here;
 * src/lib/__tests__/newsletter-config.test.ts fails while they disagree.
 *
 * A step's id is stored in newsletter_deliveries and is what stops a repeat.
 * Edit copy freely, but renaming an id would mail that step again to anyone
 * still inside its window.
 */
import { matchesCron } from './cron.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Weekdays, 14:00 to 20:55 UTC: morning to mid-afternoon in US Central. */
export const NURTURE_SEND_CRON = '*/5 14-20 * * 1-5';

/**
 * A step not sent within this many days of falling due is dropped for that
 * person. It covers a weekend, and it means switching sending on after months
 * off can't release a backlog. It is shorter than the gap between steps, so
 * two can never be due at once.
 */
export const NURTURE_GRACE_DAYS = 4;

const UTM = 'utm_source=newsletter&utm_medium=email&utm_campaign=nurture';

export interface NurtureStep {
  id: string;
  daysAfterConfirm: number;
  subject: string;
  bodyMarkdown: string;
}

export const NURTURE_STEPS: readonly NurtureStep[] = [
  {
    id: 'thesis',
    daysAfterConfirm: 3,
    subject: 'Fix what goes into the CRM first',
    bodyMarkdown: `Most AI CRM projects fail because they automate the reporting layer instead of the capture layer. Teams buy AI that summarises a pipeline nobody updated.

Capture is everything that puts information in: call logging, notes, email sync, contact enrichment, stage changes. Reporting is everything that reads it back out, like dashboards, forecasts and lead scores. Most of the spending goes to reporting, because that's the part executives see.

You may know the symptom. Leadership has a good-looking pipeline view and still asks reps to confirm every number before the board call.

Adding required fields to force better data tends to backfire. People type "N/A" or "TBD" and move on, and now the bad data looks complete.

I'd start with what the seller does between 8am and 6pm. Automate the logging and the notes there, and the forecasting tools finally have something true to read.

Here's a check you can run today. Pick a deal that changed stage last week and see whether the record tells you what happened to justify it. If you have to ask the rep, that's the gap.

[The five ways these projects fail](https://danpearson.net/news/why-ai-crm-projects-fail?${UTM})

Dan`,
  },
  {
    id: 'ladder',
    daysAfterConfirm: 10,
    subject: 'Which rung is your CRM on?',
    bodyMarkdown: `I sort CRM setups onto five rungs. Read down until one sounds like your team.

- **0, Manual.** Reps update the CRM on Friday afternoon, from memory, in a hurry.
- **1, Rules.** Workflows and sequences are running, and nobody can say why a record changed.
- **2, Assisted capture.** AI writes the notes, logs the call and proposes the stage change. A person confirms it.
- **3, Agentic execution.** Agents qualify inbound and chase stalled deals inside the CRM. A person supervises.
- **4, Self-maintaining revenue system.** The CRM fills in as a byproduct of doing the work.

You can't skip rung 2. Teams do, because it's dull, and then the agents they bought for rung 3 act on rung 0 data and do the wrong thing quickly.

If you're not sure between two rungs, take the lower one.

[The Ladder, rung by rung](https://danpearson.net/news/pipeline-automation-ladder?${UTM})

Reply with your rung if you like. I read the answers.

Dan`,
  },
  {
    id: 'audit',
    daysAfterConfirm: 17,
    subject: 'What the CRM automation audit covers',
    bodyMarkdown: `This is the email about what I sell, so skip it if you're only here for the guides.

The CRM Automation Audit takes 2 weeks and costs $2,500 flat. I go through twelve points on how data gets into your CRM, where it rots and what that does to the forecast. You get a written findings document, a prioritised roadmap and your place on the Ladder. It's yours to keep, and you can hand it to anyone to build.

It's meant for revenue teams under 50 seats. If you don't have a defined sales process yet, sort that out first, because automation makes an existing process cheaper to run and won't invent one.

All twelve questions are on the page below. You can run them yourself without talking to me.

[The twelve points, and how to book](https://danpearson.net/ai-crm-automation?${UTM})

That's the last of these. From here you'll only hear from me when there's a new teardown or guide.

Dan`,
  },
];

export interface DueStep {
  step: NurtureStep;
  /** The step that must have been sent first, or null for the first one. */
  previousStepId: string | null;
  /** Bounds on confirmed_at: after < confirmed_at <= before. */
  after: string;
  before: string;
}

/** The steps to look for at `now`, or none outside sending hours. */
export function dueNurtureSteps(now: Date): DueStep[] {
  if (!matchesCron(NURTURE_SEND_CRON, now)) return [];
  return NURTURE_STEPS.map((step, i) => {
    const before = now.getTime() - step.daysAfterConfirm * DAY_MS;
    return {
      step,
      previousStepId: i === 0 ? null : NURTURE_STEPS[i - 1].id,
      after: new Date(before - NURTURE_GRACE_DAYS * DAY_MS).toISOString(),
      before: new Date(before).toISOString(),
    };
  });
}
