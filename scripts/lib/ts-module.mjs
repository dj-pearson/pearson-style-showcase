/**
 * Loads a site module that has no imports of its own (src/lib/series.ts,
 * src/lib/crm-automation.ts) into a build script, so the script and the page
 * read one copy. Uses TypeScript because esbuild refuses to run under the
 * jsdom test environment.
 */

import { readFileSync } from 'node:fs';
import ts from 'typescript';

const cache = new Map();

export function loadTsModule(file) {
  if (!cache.has(file)) {
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const exports = {};
    new Function('exports', outputText)(exports);
    cache.set(file, exports);
  }
  return cache.get(file);
}
