/**
 * Loads a site module that imports nothing but JSON (src/lib/series.ts,
 * src/lib/crm-automation.ts) into a build script, so the script and the page
 * read one copy. Uses TypeScript because esbuild refuses to run under the
 * jsdom test environment.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';

const cache = new Map();

export function loadTsModule(file) {
  if (!cache.has(file)) {
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const exports = {};
    const require = (path) => {
      if (!path.endsWith('.json')) throw new Error(`${file} imports ${path}`);
      return { default: JSON.parse(readFileSync(join(dirname(file), path), 'utf8')) };
    };
    new Function('exports', 'require', outputText)(exports, require);
    cache.set(file, exports);
  }
  return cache.get(file);
}
