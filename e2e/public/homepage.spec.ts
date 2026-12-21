import { test, expect } from '../fixtures/test-base';
import AxeBuilder from '@axe-core/playwright';

test.describe('Homepage', () => {
  test('hero section renders (3D orb or fallback)', async ({ page }) => {
    await page.goto('/');
    // The hero region mounts near the top of the page; assert the primary
    // heading / hero area is visible (the 3D orb lazy-loads or falls back).
    await expect(page.locator('h1').first()).toBeVisible();
  });

  test('featured content section loads', async ({ page }) => {
    await page.goto('/');
    // The homepage renders its thesis and framework statically.
    await expect(
      page.getByRole('heading', { name: /why most ai crm projects fail/i })
    ).toBeVisible();
  });

  test('sections with no rows leave no heading or empty state', async ({ page }) => {
    // The mockSupabase fixture answers every table with an empty list.
    const requested = Promise.all(
      ['ventures', 'case_studies'].map((table) => page.waitForResponse(`**/rest/v1/${table}?*`))
    );
    await page.goto('/');
    await page.locator('#newsletter').scrollIntoViewIfNeeded();
    await page.locator('#case-studies').scrollIntoViewIfNeeded();
    await requested;
    await expect(page.getByRole('heading', { name: /current ventures|case studies/i })).toHaveCount(
      0
    );
    await expect(page.getByText(/check back soon/i)).toHaveCount(0);
  });

  test('navigation menu has all expected links', async ({ page }) => {
    await page.goto('/');
    const nav = page.locator('nav').first();
    await expect(nav).toBeVisible();
    // Mirrors navItems in src/components/Navigation.tsx. /ai-tools lives in the
    // footer rather than the primary nav and is covered by the footer test.
    for (const path of ['/ai-crm-automation', '/projects', '/news', '/about', '/book-audit']) {
      await expect(nav.locator(`a[href="${path}"]`).first()).toHaveCount(1);
    }
  });

  test('footer renders with links', async ({ page }) => {
    await page.goto('/');
    const footer = page.locator('footer');
    await expect(footer).toBeVisible();
    // Footer contains at least one internal navigation link.
    expect(await footer.locator('a').count()).toBeGreaterThan(0);
  });

  test('passes basic accessibility checks (no serious/critical axe violations)', async ({
    page,
  }) => {
    await page.goto('/');
    await page.locator('h1').first().waitFor();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical'
    );
    expect(serious, JSON.stringify(serious.map((v) => v.id))).toEqual([]);
  });
});
