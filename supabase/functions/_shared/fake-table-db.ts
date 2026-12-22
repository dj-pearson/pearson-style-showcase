/**
 * Test double for a PostgREST client: tables in memory, with the filters,
 * defaults and single-column unique indexes a test gives it. Rows come back as
 * copies, so a handler can't change the table by editing what it read.
 */
export type FakeTableRow = Record<string, unknown>;

export interface FakeTable {
  rows: FakeTableRow[];
  /** Column defaults for an insert. */
  defaults?: () => FakeTableRow;
  unique?: string[];
}

export function fakeTableDb(tables: Record<string, FakeTable>) {
  /** Every write, as "insert audit_triage_drafts". */
  const writes: string[] = [];
  const state: { failOn: string | null } = { failOn: null };

  const from = (name: string) => {
    const table = tables[name];
    if (!table) throw new Error(`The fake database has no table ${name}`);
    const filters: Array<(row: FakeTableRow) => boolean> = [];
    let op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
    let payload: FakeTableRow | FakeTableRow[] = {};
    let order: { column: string; ascending: boolean } | null = null;
    let max = Infinity;

    const run = () => {
      if (state.failOn === `${op} ${name}`) {
        return { data: null, error: { message: 'db is down' } };
      }
      if (op !== 'select') writes.push(`${op} ${name}`);
      if (op === 'insert') {
        const added = [payload].flat().map((row) => ({
          id: crypto.randomUUID(),
          ...table.defaults?.(),
          ...structuredClone(row),
        })) as FakeTableRow[];
        for (const column of table.unique ?? []) {
          if (added.some((row) => table.rows.some((other) => other[column] === row[column]))) {
            return { data: null, error: { code: '23505', message: `duplicate ${column}` } };
          }
        }
        table.rows.push(...added);
        return { data: structuredClone(added), error: null };
      }
      if (op === 'upsert') {
        const row = payload as FakeTableRow;
        const existing = table.rows.find((other) => other.id === row.id);
        if (existing) Object.assign(existing, structuredClone(row));
        else table.rows.push(structuredClone(row));
        return { data: null, error: null };
      }
      let hit = table.rows.filter((row) => filters.every((matches) => matches(row)));
      if (op === 'update') hit.forEach((row) => Object.assign(row, structuredClone(payload)));
      if (op === 'delete') table.rows = table.rows.filter((row) => !hit.includes(row));
      if (order) {
        const { column, ascending } = order;
        hit = [...hit].sort(
          (a, b) => String(a[column]).localeCompare(String(b[column])) * (ascending ? 1 : -1)
        );
      }
      return { data: structuredClone(hit.slice(0, max)), error: null };
    };
    const one = (required: boolean) => {
      const { data, error } = run();
      if (error || !data) return Promise.resolve({ data: null, error });
      if (data.length > 1 || (required && data.length === 0)) {
        return Promise.resolve({ data: null, error: { message: `${data.length} rows` } });
      }
      return Promise.resolve({ data: data[0] ?? null, error: null });
    };

    const query = {
      select: (_columns?: string) => query,
      insert: (row: FakeTableRow | FakeTableRow[]) => ((op = 'insert'), (payload = row), query),
      /** Matches on id only. */
      upsert: (row: FakeTableRow) => ((op = 'upsert'), (payload = row), query),
      update: (row: FakeTableRow) => ((op = 'update'), (payload = row), query),
      delete: () => ((op = 'delete'), query),
      eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), query),
      neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), query),
      is: (k: string, v: null) => (filters.push((r) => (r[k] ?? null) === v), query),
      lt: (k: string, v: string) => (filters.push((r) => String(r[k]) < v), query),
      gte: (k: string, v: string) => (filters.push((r) => String(r[k]) >= v), query),
      not: (k: string, _is: 'is', v: null) => (filters.push((r) => (r[k] ?? null) !== v), query),
      order: (column: string, { ascending }: { ascending: boolean }) => (
        (order = { column, ascending }),
        query
      ),
      limit: (n: number) => ((max = n), query),
      single: () => one(true),
      maybeSingle: () => one(false),
      then: (...args: Parameters<Promise<unknown>['then']>) => Promise.resolve(run()).then(...args),
    };
    return query;
  };
  return { db: { from }, writes, state };
}
