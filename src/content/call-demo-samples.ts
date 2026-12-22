/**
 * The three sample calls of /tools/call-to-crm-demo. Every person, number and
 * line is made up; none of it comes from a real call.
 *
 * `proposed` is what a model would hand to checkExtraction(). It was written
 * with the transcripts, so opening a sample costs nothing and needs no server.
 * The page runs it through the same checks as a pasted call.
 */
export interface SampleCall {
  id: string;
  title: string;
  /** What to look for in it. */
  about: string;
  callDate: string;
  transcript: string;
  proposed: unknown;
}

export const SAMPLE_CALLS: SampleCall[] = [
  {
    id: 'complete',
    title: 'Everything was said',
    about:
      'The price, the signing day and the next step are all said out loud, so every field can be filled.',
    callDate: '2026-12-08',
    transcript: `Marcus Bell: Thanks for making the time. Last week you said dispatch still runs on a spreadsheet.
Priya Nair: It does. I'm Priya Nair, operations director, and I have Elena Voss with me from finance.
Elena Voss: Hello. I mostly want to understand the cost.
Marcus Bell: Of course. Priya, what happens if nothing changes?
Priya Nair: We need this fixed before spring. Two trucks went to the same address twice last month.
Marcus Bell: Then twelve seats of the scheduling plan covers your dispatchers and team leads. That comes to $18,400 for the first year, onboarding included.
Elena Voss: That fits what we set aside.
Priya Nair: My worry is that the older drivers won't open another app.
Marcus Bell: They get a text message with the route. There's nothing to install.
Priya Nair: Okay, that helps. What do you need from us?
Marcus Bell: Someone to look over the agreement. I can send it today.
Elena Voss: Send the agreement to me and I'll get it to our lawyer by Friday.
Priya Nair: If the lawyer is happy, we sign on January 29th.
Marcus Bell: Good. You'll have the agreement this afternoon.`,
    proposed: {
      next_step: "Send the agreement to me and I'll get it to our lawyer by Friday.",
      close_date: 'we sign on January 29th',
      amount: 'That comes to $18,400 for the first year',
      stage: { id: 'contractsent', quote: "You'll have the agreement this afternoon." },
      objections: ["My worry is that the older drivers won't open another app."],
      contacts: [
        {
          name: 'Priya Nair',
          role: 'operations director',
          quote: "I'm Priya Nair, operations director",
        },
        { name: 'Elena Voss', role: 'finance', quote: 'I have Elena Voss with me from finance' },
      ],
    },
  },
  {
    id: 'no-close-date',
    title: 'Nobody gave a date',
    about:
      'A friendly call with no price and no close date. Both stay blank, which is what you want in the forecast.',
    callDate: '2026-12-10',
    transcript: `Dana Whitlock: Good to meet you, Tom. How are you handling renewals now?
Tom Okafor: Calendar reminders, mostly. I run customer success on my own, so if I'm out, a renewal slips.
Dana Whitlock: How often does that happen?
Tom Okafor: Often enough that my boss noticed. We're looking for something that flags them ahead of time.
Dana Whitlock: That's the core of what we do. I could show you with your own account list.
Tom Okafor: I'd like that. Could you do the demo Tuesday at ten? I'll bring Rosa Lindqvist, she owns the CRM.
Dana Whitlock: Tuesday at ten works. I'll send the invite after this.
Tom Okafor: One thing. We bought a tool like this two years ago and nobody used it after the first month.
Dana Whitlock: What went wrong?
Tom Okafor: It wanted people to type everything in twice.
Dana Whitlock: Fair. We'll start with that on Tuesday. When would you want this in place?
Tom Okafor: No idea yet. Sooner is better, but I haven't asked about money.`,
    proposed: {
      next_step: "Tuesday at ten works. I'll send the invite after this.",
      close_date: null,
      amount: null,
      stage: {
        id: 'qualifiedtobuy',
        quote: "We're looking for something that flags them ahead of time.",
      },
      objections: [
        'We bought a tool like this two years ago and nobody used it after the first month.',
      ],
      contacts: [
        { name: 'Tom Okafor', role: null, quote: 'Tom Okafor: Calendar reminders, mostly.' },
        {
          name: 'Rosa Lindqvist',
          role: 'owns the CRM',
          quote: "I'll bring Rosa Lindqvist, she owns the CRM.",
        },
      ],
    },
  },
  {
    id: 'caught-guesses',
    title: 'Two guesses, caught',
    about:
      'Two wrong answers were planted in this one: a price nobody said, and a deadline that is not a date. The check removes both.',
    callDate: '2026-12-15',
    transcript: `Ines Marchetti: You mentioned the reporting is what hurts most.
Greg Hollis: It's month end. I spend three days copying numbers between two systems, and I'm the controller, not a typist.
Ines Marchetti: What would you want instead?
Greg Hollis: Numbers I can trust without rebuilding them. But we just renewed the old system, so I'd be paying twice.
Ines Marchetti: How long is left on it?
Greg Hollis: Most of the year. I'd want to decide sometime after the busy season.
Ines Marchetti: Understood. Is it your call?
Greg Hollis: Mine and the owner's. She'll ask what it costs before she asks what it does.
Ines Marchetti: I don't want to quote before I've seen both systems. Could I look at last month's reports?
Greg Hollis: I'll send you last month's reports with the names taken out.
Ines Marchetti: Perfect. I'll come back with questions and a price.`,
    proposed: {
      next_step: "I'll send you last month's reports with the names taken out.",
      close_date: "I'd want to decide sometime after the busy season",
      amount: 'around $30,000 for the year',
      stage: null,
      objections: ["we just renewed the old system, so I'd be paying twice"],
      contacts: [
        {
          name: 'Greg Hollis',
          role: 'controller',
          quote:
            "Greg Hollis: It's month end. I spend three days copying numbers between two systems, and I'm the controller",
        },
      ],
    },
  },
];
