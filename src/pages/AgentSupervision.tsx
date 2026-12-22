import { Link } from 'react-router-dom';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import DriftReport from '@/components/DriftReport';
import { Button } from '@/components/ui/button';
import { SAMPLE_DRIFT_REPORT } from '@/lib/agent-drift-report';
import {
  SUPERVISION_BOOKING_PATH,
  SUPERVISION_LIMITS,
  SUPERVISION_META,
  SUPERVISION_STEPS,
} from '@/lib/agent-supervision';
import {
  AGENT_SUPERVISION_OFFERED,
  AGENT_SUPERVISION_PATH,
  failureModeId,
  UNSUPERVISED_AGENT,
} from '@/lib/crm-automation';
import NotFound from './NotFound';

interface AgentSupervisionProps {
  offered?: boolean;
}

const LINK = 'text-primary underline underline-offset-4';

/** The agent supervision scope of the retainer. A 404 until it is offered. */
const AgentSupervision = ({ offered = AGENT_SUPERVISION_OFFERED }: AgentSupervisionProps) => {
  if (!offered) return <NotFound />;

  return (
    <div className="min-h-screen flex flex-col">
      <SEO
        title={SUPERVISION_META.title}
        description={SUPERVISION_META.description}
        url={`https://danpearson.net${AGENT_SUPERVISION_PATH}`}
      />
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section max-w-3xl mx-auto space-y-14">
          <header className="max-w-[68ch] space-y-4">
            <h1 className="mobile-heading-lg text-foreground">{SUPERVISION_META.heading}</h1>
            <p className="text-lg leading-relaxed text-muted-foreground">
              {SUPERVISION_META.intro}
            </p>
          </header>

          <section className="max-w-[68ch] space-y-3" aria-labelledby="supervision-problem">
            <h2 id="supervision-problem" className="text-2xl font-semibold text-foreground">
              The problem it answers
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              {UNSUPERVISED_AGENT.symptom} {UNSUPERVISED_AGENT.cause}
            </p>
            <p>
              <Link
                to={`/ai-crm-automation#${failureModeId(UNSUPERVISED_AGENT.name)}`}
                className={LINK}
              >
                {UNSUPERVISED_AGENT.name}, one of the five ways this goes wrong
              </Link>
            </p>
          </section>

          <section className="space-y-6" aria-labelledby="supervision-scope">
            <h2 id="supervision-scope" className="text-2xl font-semibold text-foreground">
              What the work is
            </h2>
            <ol className="max-w-[68ch] space-y-5">
              {SUPERVISION_STEPS.map((step, index) => (
                <li key={step.name}>
                  <h3 className="font-semibold text-foreground">
                    {index + 1}. {step.name}
                  </h3>
                  <p className="mt-1 text-base leading-relaxed text-muted-foreground">
                    {step.text}
                  </p>
                </li>
              ))}
            </ol>
            <p className="max-w-[68ch] text-base leading-relaxed text-muted-foreground">
              {SUPERVISION_LIMITS}
            </p>
          </section>

          <section className="space-y-6" aria-labelledby="supervision-report">
            <h2 id="supervision-report" className="text-2xl font-semibold text-foreground">
              What the report looks like
            </h2>
            <DriftReport report={SAMPLE_DRIFT_REPORT} />
          </section>

          <section className="max-w-[68ch] space-y-5" aria-labelledby="supervision-start">
            <h2 id="supervision-start" className="text-2xl font-semibold text-foreground">
              Where it starts
            </h2>
            <p className="text-base leading-relaxed text-muted-foreground">
              With the audit, which finds out what your agents can change and what they leave
              behind. Four questions, then we talk.
            </p>
            <Button size="lg" asChild className="text-base">
              <Link to={SUPERVISION_BOOKING_PATH}>Book an audit</Link>
            </Button>
          </section>
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default AgentSupervision;
