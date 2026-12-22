import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const imports = (path: string) =>
  [...readFileSync(path, 'utf8').matchAll(/^(?:import|\} from) .*'(.+)';$/gm)].map((m) => m[1]);

/*
 * These files are in the first load of every page. The December release took
 * one path constant from crm-automation.ts into the footer, which put the whole
 * offer in front of first paint and failed the Lighthouse budget on main.
 */
describe('site-wide components stay light', () => {
  it('crm-paths imports nothing', () => {
    expect(imports('src/lib/crm-paths.ts')).toEqual([]);
  });

  it.each(['src/components/Footer.tsx', 'src/components/Navigation.tsx'])(
    '%s does not load the offer or the form code',
    (path) => {
      const found = imports(path);
      expect(found).toContain('react-router-dom');
      expect(found).not.toContain('@/lib/crm-automation');
      expect(found).not.toContain('@/lib/lead-form');
    }
  );

  it('the CRM page does not load the form code', () => {
    const found = imports('src/pages/AICrmAutomation.tsx');
    expect(found).toContain('@/lib/crm-automation');
    expect(found).not.toContain('@/lib/lead-form');
  });
});
