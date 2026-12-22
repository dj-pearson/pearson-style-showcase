/**
 * Builds /benchmarks/crm-capture and its data downloads (LEAP-010).
 *
 * Every crm-capture-<date>.json directly in content/benchmarks/ is a published
 * edition. With none there is no page, so the URL gets dist/404.html. The
 * format, the validator and the scoring are in src/lib/crm-benchmark.ts.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { escapeHtml } from './html.mjs';

export const EDITIONS_DIR = 'content/benchmarks';
const EDITION_FILE = /^crm-capture-.*\.json$/;

/** An edition in content/benchmarks/ that may not be published. */
export class BenchmarkError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BenchmarkError';
  }
}

/** src/lib/crm-benchmark.ts, bundled for node. */
export async function loadBenchmarkLib() {
  // Imported here because esbuild refuses to load under jsdom, where the tests run.
  const { build } = await import('esbuild');
  const result = await build({
    entryPoints: ['src/lib/crm-benchmark.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    logLevel: 'silent',
  });
  const code = Buffer.from(result.outputFiles[0].text).toString('base64');
  return import(`data:text/javascript;base64,${code}`);
}

/**
 * { lib, editions }, newest edition first. Throws a BenchmarkError that lists
 * everything wrong with every file, so one run shows the whole job.
 */
export async function loadBenchmark(dir = EDITIONS_DIR, lib = undefined) {
  const benchmark = lib ?? (await loadBenchmarkLib());
  const names = existsSync(dir) ? readdirSync(dir).filter((name) => EDITION_FILE.test(name)) : [];
  const problems = [];
  const files = names.map((name) => {
    let data = null;
    try {
      data = JSON.parse(readFileSync(join(dir, name), 'utf8'));
    } catch (error) {
      problems.push(`${name}: ${error.message}`);
      return null;
    }
    const { errors, todo } = benchmark.checkEdition(data);
    problems.push(...[...errors, ...todo].map((problem) => `${name}: ${problem}`));
    if (name !== `crm-capture-${data?.edition}.json`) {
      problems.push(`${name}: the file name has to be crm-capture-<edition date>.json.`);
    }
    return data;
  });
  if (problems.length) {
    throw new BenchmarkError(
      `a benchmark edition in ${dir} is not ready to publish. Fix it or move it out.\n  ${problems.join('\n  ')}`
    );
  }
  return { lib: benchmark, editions: benchmark.readyEditions(files) };
}

/** The raw data behind each edition, at the URL the Dataset JSON-LD names. */
export function writeDownloads({ lib, editions }, dist) {
  for (const edition of editions) {
    const path = join(dist, lib.benchmarkDataPath(edition.edition).slice(1));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(lib.benchmarkDownload(edition), null, 2)}\n`);
  }
}

/** The link other pages carry, or nothing while there is no edition. */
export const benchmarkLink = (benchmark) =>
  benchmark?.editions.length
    ? `\n      <p><a href="/benchmarks/crm-capture">What the AI tiers logged correctly in a test</a></p>`
    : '';

const link = (url, text) => `<a href="${escapeHtml(url)}">${escapeHtml(text)}</a>`;

function cellHtml(cell, lib) {
  if (!cell.score) return 'not tested';
  return `${lib.scoreText(cell.score)} (${lib.scoreDetail(cell.score)})`;
}

/** The page, or nothing while no edition is published (the route is then a 404). */
export function benchmarkPage({ lib, editions }, ctx) {
  if (!editions.length) return [];
  const [edition, ...earlier] = editions;
  const view = lib.benchmarkView(edition);
  const meta = lib.benchmarkMeta(view);
  const dataset = lib.benchmarkDataset(view, ctx.site);
  const path = '/benchmarks/crm-capture';
  const { tools } = edition;
  const toolName = (id) => tools.find((tool) => tool.id === id).name;

  const content = `
    <main>
      <h1>${escapeHtml(meta.heading)}</h1>
      <p>${escapeHtml(meta.intro)}</p>
      <p>Edition of <time datetime="${edition.edition}">${lib.longDate(edition.edition)}</time>. Tested by ${escapeHtml(edition.tester)}.</p>
      ${edition.findings.map((finding) => `<p>${escapeHtml(finding)}</p>`).join('\n      ')}
      <h2>Results</h2>
      <table>
        <caption>Things captured correctly, out of those that should have been</caption>
        <thead><tr><th scope="col">Check</th>${tools.map((tool) => `<th scope="col">${escapeHtml(tool.name)}, ${escapeHtml(tool.tier)}</th>`).join('')}</tr></thead>
        <tbody>
        ${view.checks
          .map(
            (check) =>
              `<tr><th scope="row">${escapeHtml(check.name)}</th>${check.cells.map((cell) => `<td>${escapeHtml(cellHtml(cell, lib))}</td>`).join('')}</tr>`
          )
          .join('\n        ')}
        </tbody>
      </table>
      <h2>How each check was tested</h2>
      <dl>
        ${view.checks
          .map(
            (check) =>
              `<dt>${escapeHtml(check.name)}</dt>${check.cells
                .map(
                  (cell) =>
                    `<dd>${escapeHtml(toolName(cell.toolId))}: ${cell.score ? `tested ${lib.longDate(cell.testedOn)}` : 'not tested'}. ${escapeHtml(cell.note)}</dd>`
                )
                .join('')}`
          )
          .join('\n        ')}
      </dl>
      <h2>Method</h2>
      ${lib
        .methodology(view)
        .map(({ heading, text }) => `<h3>${escapeHtml(heading)}</h3><p>${escapeHtml(text)}</p>`)
        .join('\n      ')}
      <h2>The tools</h2>
      ${tools
        .map(
          (tool) => `<h3>${escapeHtml(tool.name)}, ${escapeHtml(tool.tier)}</h3>
      <p>${escapeHtml(tool.price)} Read on ${lib.longDate(tool.pricingReadOn)}: ${link(tool.pricingUrl, `${tool.name} pricing`)}</p>
      <p>${escapeHtml(tool.setup)}</p>
      <p>Terms read on ${lib.longDate(tool.terms.readOn)}. ${escapeHtml(lib.TERMS_FINDINGS[tool.terms.finding])}. ${tool.terms.urls.map((url, index) => link(url, `${tool.name} terms${index ? ` (${index + 1})` : ''}`)).join(', ')}</p>`
        )
        .join('\n      ')}
      <h2>The data</h2>
      <p>${link(lib.benchmarkDataPath(edition.edition), 'Every observation, the calls and emails, and the scores (JSON)')}</p>
      ${earlier.map((old) => `<p>${link(lib.benchmarkDataPath(old.edition), `Edition of ${lib.longDate(old.edition)} (JSON)`)}</p>`).join('\n      ')}
      ${ctx.ctaHtml(lib.BENCHMARK_CTA.id, lib.BENCHMARK_CTA.category)}
    </main>`;

  return [
    {
      path,
      title: meta.title,
      description: meta.description,
      schemas: [
        {
          '@type': 'Dataset',
          ...dataset,
          creator: { '@id': `${ctx.site}/#dan-pearson` },
          publisher: { '@id': `${ctx.site}/#dan-pearson` },
        },
        ctx.person,
        ctx.breadcrumb([
          { name: 'Home', path: '/' },
          { name: 'CRM capture benchmark', path },
        ]),
      ],
      content,
      lastmod: edition.edition,
      sitemap: { priority: '0.8', changefreq: 'monthly' },
      benchmark: { title: 'CRM capture benchmark', description: meta.description },
    },
  ];
}
