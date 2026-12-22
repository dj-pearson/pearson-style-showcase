import { Link } from 'react-router-dom';
import { SERIES_ENTRIES, type SeriesEntrySummary } from '@/content/series-index.generated';
import { listedSeries, seriesEntryPath } from '@/lib/series';

interface SeriesListProps {
  entries: SeriesEntrySummary[];
  /** h2 on the series page, h3 under a series heading. */
  headingLevel?: 'h2' | 'h3';
}

/** Titles with what they cover, one per row. */
export const SeriesList = ({ entries, headingLevel: Heading = 'h2' }: SeriesListProps) => (
  <ul className="divide-y divide-border border-y border-border">
    {entries.map((entry) => (
      <li key={entry.slug} className="py-6">
        <Heading className="text-xl font-semibold leading-snug">
          <Link
            to={seriesEntryPath(entry.series, entry.slug)}
            className="hover:text-primary transition-colors"
          >
            {entry.title}
          </Link>
        </Heading>
        <p className="mt-2 max-w-[70ch] text-muted-foreground">{entry.excerpt}</p>
      </li>
    ))}
  </ul>
);

/** Every series with something published, for the topic pages. Nothing when all are empty. */
const SeriesSections = ({ entries = SERIES_ENTRIES }: { entries?: SeriesEntrySummary[] }) => (
  <>
    {listedSeries(entries).map(({ config, entries: listed }) => (
      <section key={config.id} className="py-12 border-t border-border">
        <h2 className="text-2xl font-bold mb-6">
          <Link to={config.path} className="hover:text-primary transition-colors">
            {config.name}
          </Link>
        </h2>
        <SeriesList entries={listed.slice(0, 5)} headingLevel="h3" />
      </section>
    ))}
  </>
);

export default SeriesSections;
