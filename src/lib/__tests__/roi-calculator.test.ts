import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { CRM_OPTIONS, SERVICE_TIERS } from '../crm-automation';
import {
  annualManualCost,
  auditPaybackWeeks,
  breakEvenPercent,
  breakEvenText,
  CALCULATOR_CRMS,
  citedTiers,
  CRM_AI_PRICES,
  dollars,
  firstYearCost,
  FORMULA,
  parseInputs,
  percentText,
  WORKING_WEEKS,
  weeksText,
  type AiTier,
} from '../roi-calculator';

const inputs = { seats: 20, hours: 4, hourlyCost: 60, crm: 'hubspot' as const };

describe('annualManualCost', () => {
  it('is seats x hours x 46 weeks x hourly cost', () => {
    expect(annualManualCost(inputs)).toBe(20 * 4 * 46 * 60);
    expect(annualManualCost({ seats: 1, hours: 0.5, hourlyCost: 1 })).toBe(23);
  });
});

describe('parseInputs', () => {
  it('takes four inputs in range and nothing else', () => {
    expect(parseInputs(inputs)).toEqual(inputs);
    for (const bad of [
      null,
      [],
      { ...inputs, seats: 0 },
      { ...inputs, seats: 2.5 },
      { ...inputs, seats: 1001 },
      { ...inputs, seats: '20' },
      { ...inputs, hours: 0.3 },
      { ...inputs, hours: NaN },
      { ...inputs, hourlyCost: Infinity },
      { ...inputs, crm: 'constructor' },
      { ...inputs, note: 'hello' },
    ]) {
      expect(parseInputs(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('knows the same CRMs as the audit form', () => {
    expect(Object.entries(CALCULATOR_CRMS)).toEqual(
      CRM_OPTIONS.map(({ value, label }) => [value, label])
    );
  });
});

describe('vendor prices', () => {
  const tier = CRM_AI_PRICES.tiers[0];

  it('are dated, cited on the vendor and carry no unsourced dollar figure', () => {
    expect(CRM_AI_PRICES.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(citedTiers()).toHaveLength(CRM_AI_PRICES.tiers.length);
    for (const { crm, note, billing, price, oneOff } of CRM_AI_PRICES.tiers) {
      expect(Object.keys(CALCULATOR_CRMS)).toContain(crm);
      expect(`${note} ${billing} ${oneOff?.label}`).not.toContain('$');
      for (const figure of oneOff ? [price, oneOff] : [price]) {
        expect(new URL(figure.sourceUrl).hostname).toContain(crm);
      }
    }
  });

  it('are left out when a figure has no source, the one-off fee included', () => {
    const uncited: AiTier[] = [
      { ...tier, price: { ...tier.price, sourceUrl: '' } },
      { ...tier, oneOff: { usd: 10, label: 'setup', sourceUrl: '' } },
      { ...tier, price: { usd: 5, per: 'seat' } as AiTier['price'] },
    ];
    expect(citedTiers(undefined, uncited)).toEqual([]);
    expect(citedTiers(undefined, [...uncited, tier])).toEqual([tier]);
  });

  it("put the visitor's CRM first", () => {
    expect(citedTiers('zoho')[0].crm).toBe('zoho');
    expect(citedTiers('zoho')).toHaveLength(citedTiers().length);
  });

  it('add up over a year, by seat or by account, with one-off fees', () => {
    const plain = { ...tier, oneOff: undefined, price: { ...tier.price, usd: 10 } };
    expect(firstYearCost(plain, 20)).toBe(2400);
    expect(firstYearCost({ ...plain, price: { ...plain.price, per: 'account' } }, 20)).toBe(120);
    expect(firstYearCost({ ...plain, oneOff: { usd: 5, label: '', sourceUrl: '' } }, 1)).toBe(125);
  });
});

describe('break-even and payback', () => {
  it('rounds up, and says when a price can never be won back', () => {
    expect(percentText(12.01)).toBe('13%');
    expect(percentText(breakEvenPercent(25, 100))).toBe('25%');
    expect(breakEvenText(101, 100)).toBe('costs more than all of that time is worth');
    expect(breakEvenText(100, 100)).toContain('100%');
  });

  it('reads the audit price from SERVICE_TIERS', () => {
    const price = SERVICE_TIERS[0].priceMin!;
    // A tenth of $46 a week per $1 of price: ten weeks.
    expect(auditPaybackWeeks(price * WORKING_WEEKS, 10)).toBeCloseTo(10);
    expect(weeksText(10.0000000001)).toBe('about 10 working weeks');
    expect(weeksText(0.4)).toBe('less than one working week');
    expect(weeksText(1)).toBe('about 1 working week');
    const original = SERVICE_TIERS[0].priceMin;
    try {
      SERVICE_TIERS[0].priceMin = price * 2;
      expect(auditPaybackWeeks(price * WORKING_WEEKS, 10)).toBeCloseTo(20);
    } finally {
      SERVICE_TIERS[0].priceMin = original;
    }
  });
});

/**
 * The article once stated this formula and then figures that implied 57.5
 * weeks. Every worked figure in it is recomputed here, and a new one that
 * isn't covered fails the count at the end.
 */
describe('what-crm-automation-costs', () => {
  const article = readFileSync('content/crm/what-crm-automation-costs.md', 'utf8');
  const amount = (value: string) => Number(value.replace(/[$,]/g, ''));
  const manual = (seats: number, hours: number) =>
    dollars(annualManualCost({ seats, hours, hourlyCost: 60 }));
  const find = (pattern: RegExp) => {
    const match = article.match(pattern);
    if (!match) throw new Error(`Not in the article: ${pattern}`);
    return match;
  };

  it('states the formula the calculator uses', () => {
    expect(article).toContain(
      `seats x hours per week on CRM admin x ${WORKING_WEEKS} working weeks x loaded hourly cost`
    );
    expect(FORMULA).toContain(manual(20, 4));
  });

  it('works every manual-capture figure from it', () => {
    const figures = [
      [
        find(/20-seat team losing four hours .*? is spending (\$[\d,]+) a year .*? \$60 loaded/),
        20,
        4,
      ],
      [find(/At 20 seats, 4 hours a week and \$60 loaded, that is \*\*(\$[\d,]+) a year/), 20, 4],
      [find(/Even at 2 hours a week it is (\$[\d,]+)\./), 20, 2],
      [find(/At 10 seats, 4 hours a week and \$60 loaded, manual capture costs (\$[\d,]+)/), 10, 4],
    ] as const;
    for (const [[sentence, stated], seats, hours] of figures) {
      expect(stated, sentence).toBe(manual(seats, hours));
    }
    // Nothing else in the article is this large.
    const large = article.match(/\$\d{3},\d{3}/g) ?? [];
    expect(large).toEqual(figures.map(([[, stated]]) => stated));
  });

  it('adds up its year-one table, and the shares quoted from it', () => {
    const row = (name: string) => {
      const line = article.split('\n').find((l) => l.startsWith('|') && l.includes(name))!;
      return line.match(/\$[\d,]+/g)!.map(amount);
    };
    const [diagnostic, build, platform, run] = [
      'Diagnostic  ',
      'Build  ',
      'Platform (year 1)',
      'Run and maintenance',
    ].map(row);
    const totals = row('Total year one');
    expect(totals).toEqual([0, 1].map((i) => diagnostic[i] + build[i] + platform[i] + run[i]));
    expect(row('Ongoing, year two')).toEqual([0, 1].map((i) => platform[i] + run[i]));

    const [, low, high, from, to] = find(
      /first year at the (\$[\d,]+) to (\$[\d,]+) .*? between (\d+)% and (\d+)% of that time/
    );
    expect([low, high].map(amount)).toEqual(totals);
    const annual = annualManualCost({ seats: 10, hours: 4, hourlyCost: 60 });
    expect([`${from}%`, `${to}%`]).toEqual(
      totals.map((total) => percentText(breakEvenPercent(total, annual)))
    );
  });

  it('multiplies its per-seat transcription range', () => {
    const [, low, high, yearLow, yearHigh] = find(
      /\$(\d+)-\$(\d+) per seat per month, so \*\*(\$[\d,]+)-(\$[\d,]+) a year\*\* at 20 seats/
    );
    expect([yearLow, yearHigh].map(amount)).toEqual([low, high].map((n) => Number(n) * 20 * 12));
  });

  it('left the old figures nowhere in the articles', () => {
    for (const file of readdirSync('content/crm', { recursive: true }) as string[]) {
      if (!file.endsWith('.md')) continue;
      expect(readFileSync(`content/crm/${file}`, 'utf8'), file).not.toMatch(/\$(276|138),000/);
    }
  });
});
