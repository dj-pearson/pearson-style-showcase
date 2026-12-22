/**
 * Copy for /agent-supervision, shared by the page and scripts/prerender.mjs.
 * Whether it is offered at all is AGENT_SUPERVISION_OFFERED in crm-automation.ts.
 */

export const SUPERVISION_META = {
  title: 'Agent Supervision for CRM Teams | Dan Pearson',
  heading: 'Somebody has to read what the agent wrote',
  description:
    'If an AI agent updates your CRM, agent supervision is a person reviewing what it changed each month, measuring how often it was wrong, and fixing the rules behind the mistakes.',
  intro:
    'An AI agent that updates your CRM will be wrong some of the time. The question is whether you hear it from a report or from a customer. Agent supervision is part of the Automation Retainer: each month a person checks what the agent changed and tells you what they found.',
} as const;

export const SUPERVISION_STEPS = [
  {
    name: 'A record of every change',
    text: 'Each agent write is logged with the field, the old value, the new value and what the agent based it on. If your agent keeps no such log, setting one up comes first.',
  },
  {
    name: 'A monthly review',
    text: 'I check a sample of those changes against the call, email or form they came from. The size of the sample is agreed when we scope the work.',
  },
  {
    name: 'A drift report',
    text: 'You get the number of writes reviewed, the fields they changed, the error rate and the records that need a decision. A number nobody measured is reported as unmeasured.',
  },
  {
    name: 'A change to the rules',
    text: 'When the same mistake repeats, I propose a narrower rule or take that field away from the agent. You approve it before it goes live.',
  },
] as const;

export const SUPERVISION_LIMITS =
  'This is a monthly review, not round-the-clock monitoring, and a sample can miss an error. The price is scoped to the work, because it depends on how many agents you run and how much they write.';

export const SUPERVISION_BOOKING_PATH = '/book-audit?cta=agent-supervision&intent=supervision';
