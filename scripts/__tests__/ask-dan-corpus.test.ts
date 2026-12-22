import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error - plain .mjs build script, no types
import { renderCorpus, toPassages } from '../generate-ask-dan-corpus.mjs';
// @ts-expect-error - plain .mjs helper shared with the build scripts, no types
import { readArticles } from '../lib/content.mjs';
import { CRM_FAQS } from '../../src/lib/crm-automation';
import { ASK_DAN_CORPUS } from '../../supabase/functions/_shared/ask-dan-corpus.generated';

const FILE = 'supabase/functions/_shared/ask-dan-corpus.generated.ts';

/** A stale copy would answer visitors with text the site no longer says. */
describe('ask-dan-corpus.generated.ts', () => {
  it('is up to date: run npm run generate:fallback', () => {
    expect(readFileSync(FILE, 'utf8') === renderCorpus(readArticles(), CRM_FAQS)).toBe(true);
  });

  it('has every published article and the FAQ, and nothing unpublished', () => {
    const published = readArticles()
      .filter(({ meta }: { meta: { published: boolean } }) => meta.published)
      .map(({ meta }: { meta: { slug: string } }) => meta.slug);
    expect(ASK_DAN_CORPUS.map(({ slug }) => slug).sort()).toEqual([...published, 'crm-faq'].sort());
    for (const { slug, passages } of ASK_DAN_CORPUS) {
      expect(passages.length, slug).toBeGreaterThan(4);
    }
    const draft = { meta: { slug: 'draft', title: 'Draft', published: false }, body: 'x' };
    expect(renderCorpus([draft], [])).not.toContain('"draft"');
  });

  it('holds plain text, with no markup, tables or links left in it', () => {
    for (const { passages } of ASK_DAN_CORPUS) {
      for (const { text } of passages) expect(text).not.toMatch(/\*\*|\]\(|`|^\||https?:/m);
    }
  });

  it('keeps an answer with its question and a list with its introduction', () => {
    const long = 'word '.repeat(20).trim();
    expect(
      toPassages(
        [
          '## One',
          'What to check:',
          `- **First**: ${long}\n- [Second](/news/x)`,
          '| a | b |',
          `**Is it?**\nYes, *really*. ${long}`,
          '## Sources',
          `- ${long}`,
        ].join('\n\n')
      )
    ).toEqual([
      { heading: 'One', text: `What to check:\n- First: ${long}\n- Second` },
      { heading: 'Is it?', text: `Yes, really. ${long}` },
    ]);
  });
});
