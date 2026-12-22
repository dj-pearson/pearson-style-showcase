import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';

// One article per kind, plus none for the slugs that stand in for database rows.
vi.mock('@/content/crm-article-index.generated', () => ({
  CRM_ARTICLE_INDEX: ['scorecard', 'calculator', 'book-audit', 'newsletter'].map((ctaKind) => ({
    slug: `about-${ctaKind}`,
    category: 'CRM',
    ctaKind,
  })),
}));

const { trackCTA } = vi.hoisted(() => ({ trackCTA: vi.fn() }));
vi.mock('@/components/Analytics', () => ({
  useAnalytics: () => ({ trackCTA, trackNewsletterSignup: vi.fn() }),
}));

import { SERVICE_TIERS } from '@/lib/crm-automation';
import { CALCULATOR_PATH, SCORECARD_PATH } from '@/lib/crm-paths';
import ArticleCta from '../ArticleCta';

const auditLink = () => screen.queryByRole('link', { name: 'Book an audit' });

describe('ArticleCta', () => {
  it.each(['book-audit'])(
    'shows the audit card for %s and passes the slug as the CTA id',
    async (kind) => {
      render(<ArticleCta slug={`about-${kind}`} category="CRM" />);
      expect(auditLink()).toHaveAttribute('href', `/book-audit?cta=about-${kind}`);
      expect(screen.getByText(new RegExp(`\\${SERVICE_TIERS[0].priceLabel}`))).toBeInTheDocument();
      await userEvent.setup().click(auditLink()!);
      expect(trackCTA).toHaveBeenCalledWith('Book an audit', 'Article end', '/book-audit');
    }
  );

  it('sends scorecard articles to the scorecard', async () => {
    render(<ArticleCta slug="about-scorecard" category="CRM" />);
    const link = screen.getByRole('link', { name: 'Score your CRM' });
    expect(link).toHaveAttribute('href', `${SCORECARD_PATH}?cta=about-scorecard`);
    expect(auditLink()).toBeNull();
    await userEvent.setup().click(link);
    expect(trackCTA).toHaveBeenCalledWith('Score your CRM', 'Article end', SCORECARD_PATH);
  });

  it('sends calculator articles to the calculator', async () => {
    render(<ArticleCta slug="about-calculator" category="CRM" />);
    const link = screen.getByRole('link', { name: 'Run your numbers' });
    expect(link).toHaveAttribute('href', `${CALCULATOR_PATH}?cta=about-calculator`);
    expect(auditLink()).toBeNull();
    await userEvent.setup().click(link);
    expect(trackCTA).toHaveBeenCalledWith('Run your numbers', 'Article end', CALCULATOR_PATH);
  });

  it('shows the newsletter for newsletter, even on a CRM article', () => {
    render(<ArticleCta slug="about-newsletter" category="CRM" />);
    expect(screen.getByText('The pipeline notes')).toBeInTheDocument();
    expect(auditLink()).toBeNull();
  });

  it('defaults a database article by category', () => {
    const { unmount } = render(<ArticleCta slug="from-the-database" category="CRM" />);
    expect(auditLink()).toHaveAttribute('href', '/book-audit?cta=from-the-database');
    unmount();
    render(<ArticleCta slug="from-the-database" category="AI News" />);
    expect(auditLink()).toBeNull();
    expect(screen.getByText('The pipeline notes')).toBeInTheDocument();
  });
});
