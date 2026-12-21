import { describe, expect, it } from 'vitest';
import type { ComponentProps } from 'react';
import { render, screen } from '@/test/test-utils';
import { mergeStaticArticles } from '@/lib/static-articles';
import { ArticleCard } from '../ArticleCard';

type Article = ComponentProps<typeof ArticleCard>['article'];

describe('ArticleCard view count', () => {
  it('shows nothing for an article from the built-in copy', () => {
    const [builtIn] = mergeStaticArticles([]);
    render(<ArticleCard article={builtIn as unknown as Article} />);
    expect(screen.getByText(builtIn.title as string)).toBeInTheDocument();
    expect(screen.queryByText(/views/)).toBeNull();
  });

  it('shows a counted number, including a real zero', () => {
    const [row] = mergeStaticArticles([]);
    for (const view_count of [0, 41]) {
      const { unmount } = render(
        <ArticleCard article={{ ...row, view_count } as unknown as Article} />
      );
      expect(screen.getByText(/views/).parentElement).toHaveTextContent(`${view_count} views`);
      unmount();
    }
  });
});
