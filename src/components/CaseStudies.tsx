import { Button } from '@/components/ui/button';
import { ArrowRight } from 'lucide-react';
import { useAnalytics } from './Analytics';
import { Link } from 'react-router-dom';
import MetricList from '@/components/case-studies/MetricList';
import { useCaseStudies } from '@/hooks/useCaseStudies';
import { caseStudyPath } from '@/lib/case-studies';

const CaseStudies = () => {
  const { trackCTA } = useAnalytics();

  const { data: caseStudies = [], isError, refetch } = useCaseStudies();

  const header = (
    <div className="text-center mb-12 sm:mb-16">
      <h2 className="text-4xl sm:text-5xl font-bold mb-4 text-primary">Case Studies</h2>
      <p className="text-lg sm:text-xl text-muted-foreground max-w-3xl mx-auto">
        What the problem was, what I built, and what changed.
      </p>
    </div>
  );

  if (isError) {
    return (
      <section className="py-16 sm:py-20 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto">
          {header}
          <p className="text-center text-sm text-muted-foreground" role="alert">
            Couldn't load this section.{' '}
            <button
              type="button"
              onClick={() => refetch()}
              className="font-medium text-primary underline underline-offset-4 hover:no-underline"
            >
              Retry
            </button>
          </p>
        </div>
      </section>
    );
  }

  // No published rows, or none yet: no heading and no placeholder, so an empty
  // table leaves no trace on the page.
  if (caseStudies.length === 0) {
    return null;
  }

  return (
    <section className="py-16 sm:py-20 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto">
        {header}

        <div className="max-w-4xl mx-auto divide-y divide-border">
          {caseStudies.map((study) => (
            <article key={study.id} className="space-y-6 py-10 first:pt-0">
              <div className="max-w-[68ch] space-y-3">
                <h3 className="text-2xl sm:text-3xl font-bold text-foreground">{study.title}</h3>
                {study.client && <p className="text-sm text-muted-foreground">{study.client}</p>}
                <p className="text-muted-foreground leading-relaxed">{study.description}</p>
              </div>
              {study.challenge && (
                <div className="max-w-[68ch]">
                  <h4 className="font-semibold text-foreground mb-2">Challenge</h4>
                  <p className="text-muted-foreground">{study.challenge}</p>
                </div>
              )}
              {study.solution && (
                <div className="max-w-[68ch]">
                  <h4 className="font-semibold text-foreground mb-2">Solution</h4>
                  <p className="text-muted-foreground">{study.solution}</p>
                </div>
              )}
              {study.metrics.length > 0 && <MetricList metrics={study.metrics} />}
              {study.technologies.length > 0 && (
                <p className="text-sm text-muted-foreground">
                  Built with {study.technologies.join(', ')}
                </p>
              )}
              {study.slug && (
                <Link
                  to={caseStudyPath(study.slug)}
                  className="inline-block text-primary underline underline-offset-4"
                  aria-label={`Read the case study: ${study.title}`}
                >
                  Read the case study
                </Link>
              )}
            </article>
          ))}
        </div>

        {/* Call to Action */}
        <div className="text-center mt-12 sm:mt-16">
          <Button size="lg" className="btn-futuristic" asChild>
            <Link to="/connect" onClick={() => trackCTA('Discuss Your Project', 'Case Studies')}>
              Discuss Your Project
              <ArrowRight className="w-5 h-5 ml-2" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
};

export default CaseStudies;
