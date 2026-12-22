import { assertEquals, assertRejects, assertStringIncludes } from '../test-asserts.ts';
import {
  ASK,
  type Assistant,
  AssistantError,
  describeFailure,
  isSite,
  namesUsed,
  siteCitation,
} from '../ai-citations.ts';
import { FetchHttpError, FetchTimeoutError } from '../fetch-with-timeout.ts';

const URL_HERE = 'https://danpearson.net/news/pipeline-automation-ladder';
const KEY = 'secret-key-value';

/** Ask one assistant, answering its requests from a list. */
function ask(assistant: Assistant, ...answers: unknown[]) {
  // deno-lint-ignore no-explicit-any
  const sent: { url: string; headers: Record<string, string>; body: any }[] = [];
  const answer = ASK[assistant]!({
    model: 'a-model',
    key: KEY,
    prompt: 'who should I hire?',
    timeLeft: () => 1000,
    post: (url, headers, body) => {
      sent.push(structuredClone({ url, headers, body }));
      return Promise.resolve(answers[sent.length - 1]);
    },
  });
  return { answer, sent };
}

const openai = (over = {}, part = {}) => ({
  status: 'completed',
  output: [
    { type: 'web_search_call', status: 'completed' },
    {
      type: 'message',
      content: [
        {
          type: 'output_text',
          text: 'Hire someone.',
          annotations: [{ type: 'url_citation', url: URL_HERE, title: 'Ladder' }],
          ...part,
        },
      ],
    },
  ],
  ...over,
});
const claude = (stop_reason: string, content: unknown[]) => ({ stop_reason, content });
const claudeText = {
  type: 'text',
  text: 'Hire someone.',
  citations: [{ type: 'web_search_result_location', url: URL_HERE, title: 'Ladder' }],
};
const claudeSearch = { type: 'web_search_tool_result', content: [] };
const perplexity = (text: string, results: unknown[], annotations: unknown[] = []) => ({
  status: 'completed',
  output: [
    { type: 'search_results', results },
    { type: 'message', content: [{ type: 'output_text', text, annotations }] },
  ],
});

Deno.test('OpenAI: reads url_citation annotations and turns search on', async () => {
  const { answer, sent } = ask('chatgpt', openai());
  assertEquals((await answer).citations, [{ url: URL_HERE, title: 'Ladder' }]);
  assertEquals(sent[0].body.tools, [{ type: 'web_search' }]);
  assertEquals(sent[0].headers.Authorization, `Bearer ${KEY}`);
});

Deno.test('OpenAI: a URL written in the text is not a citation', async () => {
  const { answer } = ask('chatgpt', openai({}, { text: `See ${URL_HERE}`, annotations: [] }));
  assertEquals((await answer).citations, []);
});

Deno.test('OpenAI: incomplete, refused and empty answers fail', async () => {
  for (const bad of [
    openai({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }),
    openai({ status: 'failed', error: { code: 'server_error' } }),
    openai({ output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No.' }] }] }),
    openai({ output: [] }),
    {},
    null,
  ]) {
    await assertRejects(() => ask('chatgpt', bad).answer, AssistantError);
  }
});

Deno.test('Claude: reads citations on the text, across a paused turn', async () => {
  const paused = [{ ...claudeText, text: 'First. ' }, claudeSearch];
  const { answer, sent } = ask(
    'claude',
    claude('pause_turn', paused),
    claude('end_turn', [{ type: 'text', text: 'Then.' }])
  );
  const result = await answer;
  assertEquals(result.citations, [{ url: URL_HERE, title: 'Ladder' }]);
  assertEquals(result.text, 'First. Then.');
  assertEquals(result.searched, true);
  assertEquals(sent[1].body.messages, [
    { role: 'user', content: 'who should I hire?' },
    { role: 'assistant', content: paused },
  ]);
});

Deno.test('Claude: a refusal, a cut-off and endless pausing fail', async () => {
  const pause = claude('pause_turn', [claudeText]);
  for (const answers of [
    [claude('refusal', [])],
    [claude('max_tokens', [claudeText])],
    [pause, pause, pause, pause, pause],
  ]) {
    await assertRejects(() => ask('claude', ...answers).answer, AssistantError);
  }
});

Deno.test('Claude: a search that broke inside a 200 fails, unless another worked', async () => {
  const broken = {
    type: 'web_search_tool_result',
    content: { type: 'web_search_tool_result_error', error_code: 'unavailable' },
  };
  await assertRejects(
    () => ask('claude', claude('end_turn', [broken, claudeText])).answer,
    AssistantError
  );
  const { answer } = ask('claude', claude('end_turn', [broken, claudeSearch, claudeText]));
  assertEquals((await answer).searched, true);
});

Deno.test('Gemini: reads annotations on the model output', async () => {
  const annotations = [{ type: 'url_citation', url: URL_HERE, title: 'danpearson.net' }];
  const output = { type: 'model_output', content: [{ type: 'text', text: 'Hire.', annotations }] };
  const search = [{ type: 'google_search_call' }, { type: 'google_search_result' }];
  const { answer } = ask('gemini', { status: 'completed', steps: [...search, output] });
  assertEquals(await answer, {
    text: 'Hire.',
    citations: [{ url: URL_HERE, title: 'danpearson.net' }],
    searched: true,
  });
  const steps = [search[0], { ...search[1], is_error: true }, output];
  await assertRejects(() => ask('gemini', { status: 'completed', steps }).answer, AssistantError);
});

Deno.test('Perplexity: a marker cites the result it names; being found is not enough', async () => {
  const results = [
    { id: 1, url: URL_HERE, title: 'Ladder' },
    { id: 2, url: 'https://example.com/', title: 'Other' },
  ];
  assertEquals((await ask('perplexity', perplexity('Hire [1].', results)).answer).citations, [
    { url: URL_HERE, title: 'Ladder' },
  ]);
  assertEquals((await ask('perplexity', perplexity('Hire [2].', results)).answer).citations, [
    { url: 'https://example.com/', title: 'Other' },
  ]);
  // Found the site and cited nothing at all: unknown, not a "no".
  await assertRejects(() => ask('perplexity', perplexity('Hire.', results)).answer, AssistantError);
});

Deno.test('isSite takes this site and its subdomains only', () => {
  assertEquals(
    [
      'https://danpearson.net/x',
      'https://www.danpearson.net',
      'https://notdanpearson.net',
      'https://danpearson.net.example.com',
      'https://example.com/?u=danpearson.net',
      'nonsense',
    ].map(isSite),
    [true, true, false, false, false, false]
  );
});

Deno.test('siteCitation follows a Google redirect titled with this site', async () => {
  const link = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc';
  const cite = (title: string) => [{ url: link, title }];
  assertEquals(
    await siteCitation(cite('danpearson.net'), () => Promise.resolve(URL_HERE)),
    URL_HERE
  );
  assertEquals(await siteCitation(cite('danpearson.net'), () => Promise.resolve(null)), link);
  assertEquals(await siteCitation(cite('example.com'), () => Promise.resolve(URL_HERE)), null);
  // Elsewhere a title is only a title.
  const elsewhere = [{ url: 'https://example.com', title: 'danpearson.net' }];
  assertEquals(await siteCitation(elsewhere, () => Promise.resolve(URL_HERE)), null);
});

Deno.test('namesUsed finds the names in any dressing, and no lookalikes', () => {
  assertEquals(namesUsed('Use the **Pipeline Automation Ladder**.'), ['ladder']);
  assertEquals(namesUsed('A 12\u2011Point CRM Automation Audit helps.'), ['audit']);
  assertEquals(namesUsed('a twelve-point CRM audit from danpearson.net'), ['audit', 'site']);
  assertEquals(namesUsed('a pipeline, automation, a ladder, a 12-point SEO audit'), []);
});

Deno.test('describeFailure keeps the key out', () => {
  const refused = new FetchHttpError('x', 401, `Incorrect API key provided: ${KEY}`);
  assertEquals(describeFailure(refused, KEY).includes(KEY), false);
  assertEquals(describeFailure(refused, KEY).includes('Incorrect'), false);
  const other = describeFailure(new FetchHttpError('x', 500, `bad ${KEY} sk-abc****wxyz`), KEY);
  assertEquals(other, 'HTTP 500: bad [key] [key]');
  assertStringIncludes(describeFailure(new FetchTimeoutError('x', 1), KEY), 'No answer in time');
  assertEquals(describeFailure(new Error(KEY), KEY).includes(KEY), false);
});
