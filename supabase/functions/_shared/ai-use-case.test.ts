import { assertEquals } from './test-asserts.ts';
import { configsForUseCase } from './ai-use-case.ts';

const row = (name: string, use_case: string | null) => ({ name, use_case });
const names = (rows: { name: string }[]) => rows.map(({ name }) => name);

Deno.test("a model kept for the call demo is not an 'all' model", () => {
  const rows = [row('demo', 'call_extraction'), row('gen', 'general')];
  assertEquals(names(configsForUseCase(rows, 'call_extraction')), ['demo']);
  for (const job of ['article_generation', 'audit_triage', 'site_answers', 'ticket_response']) {
    assertEquals(names(configsForUseCase(rows, job)), ['gen'], job);
  }
});

Deno.test('tagged comes before all, and all before general', () => {
  const rows = [row('gen', null), row('all', ' all '), row('two', 'site_answers, audit_triage')];
  assertEquals(names(configsForUseCase(rows, 'audit_triage')), ['two']);
  assertEquals(names(configsForUseCase(rows, 'article_generation')), ['all']);
  assertEquals(names(configsForUseCase(rows.slice(0, 1), 'article_generation')), ['gen']);
});
