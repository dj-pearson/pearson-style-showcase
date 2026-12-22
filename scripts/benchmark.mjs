#!/usr/bin/env node
/**
 * Tools for the CRM capture benchmark. See docs/benchmarks/crm-capture-protocol.md.
 *
 *   npm run benchmark -- check results.json   what is wrong, what is left, the scores so far
 *   npm run benchmark -- docs                 rewrite the scripts and template from the kit
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { benchmarkDocs } from './lib/benchmark-docs.mjs';
import { loadBenchmarkLib } from './lib/benchmark-page.mjs';

const [command, file] = process.argv.slice(2);
const lib = await loadBenchmarkLib();

if (command === 'docs') {
  const newest = Object.keys(lib.KITS).sort((a, b) => Number(b) - Number(a))[0];
  for (const [path, text] of Object.entries(await benchmarkDocs(lib.KITS[newest]))) {
    writeFileSync(path, text);
    console.log(`wrote ${path}`);
  }
} else if (command === 'check' && file) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    console.error(`${file}: ${error.message}`);
    process.exit(1);
  }
  const { errors, todo } = lib.checkEdition(data);
  if (errors.length) {
    console.log(`Wrong in the file:\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  const { kit, checks } = lib.benchmarkView(data);
  for (const check of checks.filter(({ id }) => id in kit.checks)) {
    const cells = check.cells.map(
      ({ score }, index) =>
        `${data.tools[index].name || data.tools[index].id}: ${score ? `${lib.scoreText(score)} (${lib.scoreDetail(score)})` : 'no score'}`
    );
    console.log(`${check.id}\n  ${cells.join('\n  ')}`);
  }
  console.log(
    todo.length
      ? `\nThe format is fine. Before it can be published:\n  ${todo.join('\n  ')}`
      : `\nReady. Save it as content/benchmarks/crm-capture-${data.edition}.json to publish it.`
  );
} else {
  console.error('Usage: npm run benchmark -- check <file>, or npm run benchmark -- docs');
  process.exit(1);
}
