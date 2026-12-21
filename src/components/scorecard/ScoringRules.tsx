import { PIPELINE_AUTOMATION_LADDER } from '@/lib/crm-automation';
import { SCORING_RULES } from '@/lib/scorecard';

/** The scoring rule in words. The rungs come from the same module that does the scoring. */
const ScoringRules = () => (
  <section aria-labelledby="scoring" className="max-w-[68ch] space-y-4 text-base leading-relaxed">
    <h2 id="scoring" className="text-xl sm:text-2xl font-bold text-foreground">
      How the scoring works
    </h2>
    <p className="text-muted-foreground">
      Your rung comes from which checks pass, not from a total. That follows the Pipeline Automation
      Ladder: rung 2 is automatic capture, and it can&apos;t be skipped, so strong answers elsewhere
      never make up for a weak one in Capture.
    </p>
    <dl className="space-y-3">
      {SCORING_RULES.map(({ rung, needs }) => (
        <div key={rung}>
          <dt className="font-semibold text-foreground">
            Rung {rung}: {PIPELINE_AUTOMATION_LADDER.find((r) => r.rung === rung)?.name}
          </dt>
          <dd className="text-muted-foreground">{needs}</dd>
        </div>
      ))}
    </dl>
    <p className="text-muted-foreground">
      Points only pick your weakest group. The lowest answer earns 0, each one above it earns a
      point more, and the group with the smallest share of its possible points is the weakest.
      Capture wins a tie. The fixes start with whatever keeps you off the next rung, in the order
      Capture, Data, Flow, then your lowest remaining answers.
    </p>
    <p className="text-muted-foreground">
      The percentages for conversations and stage changes are the Ladder&apos;s own. The other
      cut-offs are judgement calls. Nothing here compares you with other companies. If nobody knows
      an answer, it counts as the lowest one, because a check nobody can answer isn&apos;t being
      kept.
    </p>
  </section>
);

export default ScoringRules;
