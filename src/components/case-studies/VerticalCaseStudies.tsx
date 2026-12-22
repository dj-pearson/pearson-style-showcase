import { Link } from 'react-router-dom';
import { useCaseStudies } from '@/hooks/useCaseStudies';
import { caseStudiesForArticle, caseStudyPath, isVerticalArticle } from '@/lib/case-studies';

/** Links a vertical article to its published case studies. Nothing when there are none. */
const VerticalCaseStudies = ({ slug }: { slug: string }) => {
  const { data = [] } = useCaseStudies({ enabled: isVerticalArticle(slug) });
  const studies = caseStudiesForArticle(data, slug);
  if (studies.length === 0) return null;

  return (
    <aside className="mt-12" aria-label="Case studies">
      <p className="text-lg font-semibold text-foreground">Case studies</p>
      <ul className="mt-2 space-y-2">
        {studies.map((study) => (
          <li key={study.id}>
            <Link
              to={caseStudyPath(study.slug as string)}
              className="text-primary underline underline-offset-4"
            >
              {study.title}
            </Link>
          </li>
        ))}
      </ul>
    </aside>
  );
};

export default VerticalCaseStudies;
