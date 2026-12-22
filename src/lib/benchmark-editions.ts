import { readyEditions } from '@/lib/crm-benchmark';

/**
 * The published editions of the CRM capture benchmark, newest first. The glob
 * looks in content/benchmarks/ itself, so the kits below it, the template in
 * docs/ and the test fixture never match. It loads the results with it: only
 * the benchmark page may import this file.
 */
export const PUBLISHED_EDITIONS = readyEditions(
  Object.values(
    import.meta.glob('/content/benchmarks/crm-capture-*.json', { eager: true, import: 'default' })
  )
);
