import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import MetricList from '@/components/case-studies/MetricList';
import { Button } from '@/components/ui/button';
import { publicDb } from '@/integrations/supabase/public-client';
import {
  caseStudyMeta,
  caseStudyPrerenderKey,
  publicCaseStudy,
  type CaseStudyRow,
  type CaseStudyView,
} from '@/lib/case-studies';
import { bookAuditPath } from '@/lib/lead-form';
import { readPrerenderData } from '@/lib/prerenderData';
import { validateSlug } from '@/lib/security';
import NotFound from './NotFound';

/** One published case study. A draft, or a slug nothing has, is a 404. */
const CaseStudy = () => {
  const { slug: param = '' } = useParams<{ slug: string }>();
  const slug = validateSlug(param);
  const prerendered = slug
    ? readPrerenderData<CaseStudyView>(caseStudyPrerenderKey(slug))
    : undefined;

  const {
    data: study,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ['case-study', slug],
    queryFn: async () => {
      const { data, error: readError } = await publicDb
        .from('case_studies')
        .select('*')
        .eq('slug' as 'id', slug as string)
        .eq('status', 'published')
        .maybeSingle();
      if (readError) throw readError;
      return data ? publicCaseStudy(data as CaseStudyRow) : null;
    },
    enabled: slug !== null,
    staleTime: 10 * 60 * 1000,
    initialData: prerendered?.data,
    initialDataUpdatedAt: prerendered?.updatedAt,
  });

  if (!slug || (!isLoading && !error && !study)) return <NotFound />;

  const meta = study ? caseStudyMeta(study) : null;

  return (
    <div className="min-h-screen flex flex-col">
      {study && meta ? (
        <SEO
          title={meta.title}
          description={meta.description}
          url={meta.url}
          type="article"
          publishedTime={study.createdAt ?? undefined}
          modifiedTime={study.updatedAt ?? undefined}
          structuredData={{ type: 'article', data: meta.article }}
        />
      ) : (
        <SEO
          title="Case study | Dan Pearson"
          description="A CRM automation case study."
          noIndex={true}
        />
      )}
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 sm:pt-24 mobile-container">
        <div className="mobile-section max-w-3xl mx-auto">
          {study ? (
            <article className="space-y-12">
              <header className="max-w-[68ch] space-y-4">
                <h1 className="mobile-heading-lg text-foreground">{study.title}</h1>
                <p className="text-lg leading-relaxed text-muted-foreground">{study.description}</p>
              </header>

              <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                {study.client && <Fact term="Client">{study.client}</Fact>}
                {study.vertical && <Fact term="Industry">{study.vertical.label}</Fact>}
                {study.rungBefore && (
                  <Fact term="Ladder rung before">
                    {study.rungBefore.rung}: {study.rungBefore.name}
                  </Fact>
                )}
                {study.rungAfter && (
                  <Fact term="Ladder rung after">
                    {study.rungAfter.rung}: {study.rungAfter.name}
                  </Fact>
                )}
                {study.technologies.length > 0 && (
                  <Fact term="Built with">{study.technologies.join(', ')}</Fact>
                )}
              </dl>

              {study.challenge && <Prose heading="The problem">{study.challenge}</Prose>}
              {study.solution && <Prose heading="What I built">{study.solution}</Prose>}

              {study.metrics.length > 0 && (
                <section className="space-y-5">
                  <h2 className="text-2xl font-semibold text-foreground">What changed</h2>
                  <MetricList metrics={study.metrics} />
                </section>
              )}

              <footer className="space-y-5">
                {study.vertical?.article && (
                  <p className="text-base text-muted-foreground">
                    The method behind this:{' '}
                    <Link
                      to={`/news/${study.vertical.article.slug}`}
                      className="text-primary underline underline-offset-4"
                    >
                      {study.vertical.article.title}
                    </Link>
                  </p>
                )}
                {study.link && (
                  <p>
                    <a
                      href={study.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline underline-offset-4"
                    >
                      Visit {study.client}
                    </a>
                  </p>
                )}
                <Button size="lg" asChild className="text-base">
                  <Link to={bookAuditPath(`case-study-${slug}`)}>Book an audit</Link>
                </Button>
              </footer>
            </article>
          ) : isLoading ? (
            <p role="status" className="flex items-center gap-3 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              Loading the case study...
            </p>
          ) : (
            <div role="alert" className="max-w-[68ch] space-y-5">
              <h1 className="mobile-heading-lg text-foreground">The case study didn't load</h1>
              <p className="text-base text-muted-foreground">Something failed on my end.</p>
              <Button onClick={() => refetch()}>Try again</Button>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

const Fact = ({ term, children }: { term: string; children: ReactNode }) => (
  <div>
    <dt className="text-sm text-muted-foreground">{term}</dt>
    <dd className="text-base text-foreground">{children}</dd>
  </div>
);

const Prose = ({ heading, children }: { heading: string; children: string }) => (
  <section className="max-w-[68ch] space-y-3">
    <h2 className="text-2xl font-semibold text-foreground">{heading}</h2>
    {children.split(/\n{2,}/).map((paragraph) => (
      <p key={paragraph} className="text-base leading-relaxed text-muted-foreground">
        {paragraph}
      </p>
    ))}
  </section>
);

export default CaseStudy;
