import Navigation from '@/components/Navigation';
import Footer from '@/components/Footer';
import SEO from '@/components/SEO';
import StructuredData from '@/components/SEO/StructuredData';
import Breadcrumbs from '@/components/Breadcrumbs';
import { SERIES_ENTRIES } from '@/content/series-index.generated';
import { getCanonicalUrl } from '@/lib/seo';
import { SERIES, type SeriesConfig, type SeriesId } from '@/lib/series';
import { SeriesList } from './SeriesList';

/** The list page of a series. Noindexed until something is published. */
const SeriesIndex = ({ series }: { series: SeriesId }) => {
  const config: SeriesConfig = SERIES[series];
  const entries = SERIES_ENTRIES.filter((entry) => entry.series === series);
  const url = getCanonicalUrl(config.path);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <SEO
        title={config.title}
        description={config.description}
        url={url}
        type="website"
        noIndex={entries.length === 0}
      />
      <StructuredData
        type="website"
        data={{ name: config.h1, description: config.description, url }}
      />
      <Navigation />
      <main id="main-content" className="flex-1 pt-20 px-4 md:px-6 pb-16">
        <div className="container mx-auto max-w-4xl">
          <Breadcrumbs items={[{ label: config.name, path: config.path }]} className="mb-6" />
          <header className="mb-10">
            <h1 className="text-4xl md:text-5xl font-bold leading-tight">{config.h1}</h1>
            <p className="mt-4 max-w-[65ch] text-xl text-muted-foreground">{config.intro}</p>
          </header>
          {entries.length > 0 ? <SeriesList entries={entries} /> : <p>{config.empty}</p>}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default SeriesIndex;
