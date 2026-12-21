import { describe, it, expect } from 'vitest';
import { mergeStaticArticles, searchStaticArticles, sortArticleListing } from '../static-articles';
import { CRM_ARTICLE_INDEX } from '@/content/crm-article-index.generated';

describe('mergeStaticArticles', () => {
  it('adds every built-in article when the database returns nothing', () => {
    expect(mergeStaticArticles([])).toHaveLength(CRM_ARTICLE_INDEX.length);
    expect(mergeStaticArticles(null)).toHaveLength(CRM_ARTICLE_INDEX.length);
  });

  it('lets a database row win over the built-in copy of the same slug', () => {
    const slug = CRM_ARTICLE_INDEX[0].slug;
    const merged = mergeStaticArticles([{ slug, title: 'Edited in the admin' }]);

    expect(merged.filter((a) => a.slug === slug)).toHaveLength(1);
    expect(merged.find((a) => a.slug === slug)).toMatchObject({ title: 'Edited in the admin' });
    expect(merged).toHaveLength(CRM_ARTICLE_INDEX.length);
  });

  it('keeps database rows that have no built-in counterpart', () => {
    const merged = mergeStaticArticles([{ slug: 'some-other-article' }]);
    expect(merged.some((a) => a.slug === 'some-other-article')).toBe(true);
    expect(merged).toHaveLength(CRM_ARTICLE_INDEX.length + 1);
  });

  it('leaves the view count unknown for an article with no row, not zero', () => {
    const merged = mergeStaticArticles([]) as { view_count: number | null }[];
    expect(merged.every((a) => a.view_count === null)).toBe(true);
  });
});

describe('sortArticleListing', () => {
  it('puts featured first, then newest', () => {
    const sorted = sortArticleListing([
      { slug: 'old', featured: false, created_at: '2026-01-01T00:00:00Z' },
      { slug: 'new', featured: false, created_at: '2026-06-01T00:00:00Z' },
      { slug: 'star', featured: true, created_at: '2025-01-01T00:00:00Z' },
    ]);
    expect(sorted.map((a) => a.slug)).toEqual(['star', 'new', 'old']);
  });

  it('does not mutate its input', () => {
    const input = [
      { slug: 'a', featured: false, created_at: '2026-01-01T00:00:00Z' },
      { slug: 'b', featured: true, created_at: '2026-01-01T00:00:00Z' },
    ];
    sortArticleListing(input);
    expect(input.map((a) => a.slug)).toEqual(['a', 'b']);
  });
});

describe('searchStaticArticles', () => {
  const sample = CRM_ARTICLE_INDEX[0];

  it('matches a built-in article by title', () => {
    const hits = searchStaticArticles(sample.title);
    expect(hits.some((a) => a.slug === sample.slug)).toBe(true);
  });

  it('matches on category and tags, not just the title', () => {
    expect(searchStaticArticles(sample.category).length).toBeGreaterThan(0);
    expect(searchStaticArticles(sample.tags[0]).length).toBeGreaterThan(0);
  });

  it('ignores case', () => {
    expect(searchStaticArticles(sample.title.toUpperCase())).toEqual(
      searchStaticArticles(sample.title.toLowerCase())
    );
  });

  it('skips slugs the database already returned, so nothing is listed twice', () => {
    const hits = searchStaticArticles(sample.title, { excludeSlugs: [sample.slug] });
    expect(hits.some((a) => a.slug === sample.slug)).toBe(false);
  });

  it('returns nothing for a query too short to be meaningful', () => {
    expect(searchStaticArticles('a')).toEqual([]);
    expect(searchStaticArticles('   ')).toEqual([]);
  });

  it('returns nothing when no built-in article matches', () => {
    expect(searchStaticArticles('zzzzz-no-such-article')).toEqual([]);
  });

  it('honours the limit', () => {
    expect(searchStaticArticles(sample.category, { limit: 1 })).toHaveLength(1);
  });
});
