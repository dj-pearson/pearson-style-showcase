import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { CRM_ARTICLE_INDEX } from '@/content/crm-article-index.generated';
import {
  AUTOMATED_CATEGORIES,
  NOINDEXED_SLUGS,
  isArticleIndexed,
  isListingIndexed,
} from '@/lib/indexing';

const article = (author: string | null, category: string | null) => ({
  slug: 's',
  author,
  category,
});

describe('isArticleIndexed', () => {
  it('indexes all twelve CRM articles', () => {
    expect(CRM_ARTICLE_INDEX).toHaveLength(12);
    expect(CRM_ARTICLE_INDEX.filter((a) => !isArticleIndexed(a))).toEqual([]);
  });

  it('indexes articles Dan wrote, whatever the topic', () => {
    expect(isArticleIndexed(article('Dan Pearson', 'Reselling'))).toBe(true);
    expect(isArticleIndexed(article(' dan pearson ', null))).toBe(true);
  });

  it.each([
    ['AI Content Generator', 'Artificial Intelligence'],
    ['AI Content Generator', 'CRM'],
    ['BuildDesk Team', 'Product Reviews'],
    ['Build Desk Team', 'Build Desk'],
    ['Someone New', 'CRM'],
    [null, 'Technology'],
  ])('noindexes %s in %s', (author, category) => {
    expect(isArticleIndexed(article(author, category))).toBe(false);
  });

  // Both pipelines publish under Dan's byline, so only the category tells
  // their articles from his. Read the category each one writes from its source:
  // a renamed category would put its output straight back in the index.
  it.each([
    ['generate-ai-article', /const CATEGORY = '([^']+)'/],
    ['amazon-article-pipeline', /category: '([^']+)',\s*published:/],
  ])('noindexes what %s publishes', (name, pattern) => {
    const source = readFileSync(`supabase/functions/${name}/index.ts`, 'utf8');
    const category = source.match(pattern)?.[1];
    expect(AUTOMATED_CATEGORIES).toContain(category);
    expect(isArticleIndexed(article('Dan Pearson', category!))).toBe(false);
  });
});

describe('NOINDEXED_SLUGS', () => {
  it('keeps an article out although Dan wrote it', () => {
    expect(NOINDEXED_SLUGS).toHaveLength(3);
    for (const slug of NOINDEXED_SLUGS) {
      expect(isArticleIndexed({ slug, author: 'Dan Pearson', category: 'CRM' })).toBe(false);
    }
  });
});

describe('isListingIndexed', () => {
  it('needs one indexed article', () => {
    const generated = article('AI Content Generator', 'Technology');
    expect(isListingIndexed([])).toBe(false);
    expect(isListingIndexed([generated])).toBe(false);
    expect(isListingIndexed([generated, article('Dan Pearson', 'CRM')])).toBe(true);
  });
});
