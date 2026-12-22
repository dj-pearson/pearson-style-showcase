/**
 * Asking an AI assistant's API a question with web search on, and reading which
 * pages it cited (LEAP-013). Request and response shapes were checked against
 * each provider's docs on 2026-12-22:
 *
 *   OpenAI      POST /v1/responses        output_text annotations
 *   Claude      POST /v1/messages         text block citations
 *   Gemini      POST /v1beta/interactions model_output annotations
 *   Perplexity  POST /v1/agent            annotations, or [n] markers that name
 *                                         an entry of its search_results
 *
 * A citation is only ever taken from that structured data. The answer's prose
 * is searched for one thing: a name used without a link (namesUsed).
 *
 * An adapter returns a complete answer or throws. A refusal, a truncated
 * answer and a search that broke are all failures: none of them shows whether
 * the site would have been cited.
 */
import { FetchHttpError, FetchTimeoutError } from './fetch-with-timeout.ts';

export const SITE_HOST = 'danpearson.net';

export const ASSISTANTS = [
  'chatgpt',
  'claude',
  'gemini',
  'perplexity',
  'google_ai_overviews',
] as const;
export type Assistant = (typeof ASSISTANTS)[number];

/** Which ai_model_configs provider asks which assistant. */
export const ASSISTANT_FOR_PROVIDER: Record<string, Assistant | undefined> = {
  openai: 'chatgpt',
  claude: 'claude',
  'gemini-paid': 'gemini',
  'gemini-free': 'gemini',
  perplexity: 'perplexity',
};

/** Assistants with no API to ask. */
export const NOT_MEASURABLE: Partial<Record<Assistant, string>> = {
  google_ai_overviews: 'Google has no API that returns AI Overviews.',
};

export interface Citation {
  url: string;
  title: string;
}

export interface Answer {
  text: string;
  citations: Citation[];
  /** False when the model answered from memory, so it had nothing to cite. */
  searched: boolean;
}

/** POST JSON and return the parsed body; throws on a timeout or a non-2xx. */
export type Post = (
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number
) => Promise<unknown>;

export interface AskInput {
  model: string;
  key: string;
  prompt: string;
  post: Post;
  /** Milliseconds left for this question, asked before every request. */
  timeLeft: () => number;
}

/** A failure whose message is safe to store and show. */
export class AssistantError extends Error {}

/** Sent with every question, so the four are asked for the same thing. */
export const INSTRUCTIONS = 'Search the web before answering, and cite your sources.';
/** Perplexity's docs: whether [n] markers appear depends on asking for them. */
const PERPLEXITY_INSTRUCTIONS = `${INSTRUCTIONS} Cite inline using bracketed markers, one source per bracket, like [1][2].`;

const MAX_OUTPUT_TOKENS = 16_000;
const MAX_SEARCHES = 5;
/** Claude can pause a long search turn; each resume is another request. */
const MAX_RESUMES = 3;

// Provider answers are untyped JSON; every read below allows for a missing field.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const list = (value: unknown): Json[] => (Array.isArray(value) ? value : []);

function complete(answer: Answer): Answer {
  if (!answer.text.trim()) throw new AssistantError('The assistant returned no text.');
  return answer;
}

function requireStatus(status: unknown, detail?: unknown) {
  if (status === 'completed') return;
  throw new AssistantError(
    `The answer did not complete (status ${String(status)}${detail ? `, ${String(detail)}` : ''}).`
  );
}

/** Every search the assistant made broke, so it had nothing to cite from. */
function requireWorkingSearch(searches: { failed: boolean }[]) {
  if (searches.length > 0 && searches.every(({ failed }) => failed)) {
    throw new AssistantError("The assistant's web search failed, so it had nothing to cite.");
  }
}

const urlCitations = (annotations: unknown): Citation[] =>
  list(annotations)
    .filter((a) => a?.type === 'url_citation' && typeof a.url === 'string')
    .map((a) => ({ url: a.url, title: String(a.title ?? '') }));

async function askOpenAI({ model, key, prompt, post, timeLeft }: AskInput): Promise<Answer> {
  const data: Json = await post(
    'https://api.openai.com/v1/responses',
    { Authorization: `Bearer ${key}` },
    {
      model,
      instructions: INSTRUCTIONS,
      input: prompt,
      tools: [{ type: 'web_search' }],
      max_output_tokens: MAX_OUTPUT_TOKENS,
      store: false,
    },
    timeLeft()
  );
  requireStatus(data?.status, data?.incomplete_details?.reason ?? data?.error?.code);
  const output = list(data.output);
  const searches = output.filter((item) => item?.type === 'web_search_call');
  requireWorkingSearch(searches.map((item) => ({ failed: item.status === 'failed' })));
  const parts = output
    .filter((item) => item?.type === 'message')
    .flatMap((item) => list(item.content));
  if (parts.some((part) => part?.type === 'refusal')) {
    throw new AssistantError('The assistant declined to answer.');
  }
  return complete({
    text: parts.map((part) => part?.text ?? '').join('\n'),
    citations: parts.flatMap((part) => urlCitations(part?.annotations)),
    searched: searches.length > 0,
  });
}

async function askClaude({ model, key, prompt, post, timeLeft }: AskInput): Promise<Answer> {
  const messages: Json[] = [{ role: 'user', content: prompt }];
  const blocks: Json[] = [];
  for (let request = 0; ; request++) {
    const data: Json = await post(
      'https://api.anthropic.com/v1/messages',
      { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      {
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: INSTRUCTIONS,
        messages,
        // The basic version: every model takes it, and it puts citations
        // straight on the text. No refusal fallback, because the answer has to
        // come from the model it is recorded under.
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: MAX_SEARCHES }],
      },
      timeLeft()
    );
    blocks.push(...list(data?.content));
    if (data?.stop_reason === 'end_turn') break;
    if (data?.stop_reason === 'refusal') {
      throw new AssistantError('The assistant declined to answer.');
    }
    if (data?.stop_reason !== 'pause_turn' || request >= MAX_RESUMES) {
      throw new AssistantError(
        `The answer did not complete (stop reason ${String(data?.stop_reason)}).`
      );
    }
    messages.push({ role: 'assistant', content: data.content });
  }
  const results = blocks.filter((block) => block?.type === 'web_search_tool_result');
  // A failed search answers 200, with one error object where the list would be.
  requireWorkingSearch(results.map((block) => ({ failed: !Array.isArray(block.content) })));
  const text = blocks.filter((block) => block?.type === 'text');
  return complete({
    text: text.map((block) => block.text ?? '').join(''),
    citations: text
      .flatMap((block) => list(block.citations))
      .filter((c) => c?.type === 'web_search_result_location' && typeof c.url === 'string')
      .map((c) => ({ url: c.url, title: String(c.title ?? '') })),
    searched: results.length > 0,
  });
}

async function askGemini({ model, key, prompt, post, timeLeft }: AskInput): Promise<Answer> {
  const data: Json = await post(
    'https://generativelanguage.googleapis.com/v1beta/interactions',
    { 'x-goog-api-key': key, 'Api-Revision': '2026-05-20' },
    {
      model,
      system_instruction: INSTRUCTIONS,
      input: prompt,
      tools: [{ type: 'google_search' }],
      store: false,
    },
    timeLeft()
  );
  requireStatus(data?.status);
  const steps = list(data.steps);
  requireWorkingSearch(
    steps
      .filter((step) => step?.type === 'google_search_result')
      .map((step) => ({ failed: step.is_error === true }))
  );
  const parts = steps
    .filter((step) => step?.type === 'model_output')
    .flatMap((step) => list(step.content))
    .filter((part) => part?.type === 'text');
  return complete({
    text: parts.map((part) => part.text ?? '').join('\n'),
    citations: parts.flatMap((part) => urlCitations(part.annotations)),
    searched: steps.some((step) => step?.type === 'google_search_call'),
  });
}

async function askPerplexity({ model, key, prompt, post, timeLeft }: AskInput): Promise<Answer> {
  const data: Json = await post(
    'https://api.perplexity.ai/v1/agent',
    { Authorization: `Bearer ${key}` },
    {
      model,
      instructions: PERPLEXITY_INSTRUCTIONS,
      input: prompt,
      tools: [{ type: 'web_search' }],
      // The default of 1 leaves no step to answer in after a search.
      max_steps: MAX_SEARCHES,
      max_output_tokens: MAX_OUTPUT_TOKENS,
      store: false,
    },
    timeLeft()
  );
  requireStatus(data?.status, data?.error?.code);
  const output = list(data.output);
  const searches = output.filter((item) => item?.type === 'search_results');
  const parts = output
    .filter((item) => item?.type === 'message')
    .flatMap((item) => list(item.content))
    .filter((part) => part?.type === 'output_text');
  const text = parts.map((part) => part.text ?? '').join('\n');

  const found = searches
    .flatMap((item) => list(item.results))
    .filter((result) => typeof result?.url === 'string');
  const marked = new Set([...text.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1])));
  const citations = [
    ...parts.flatMap((part) => urlCitations(part.annotations)),
    ...found
      .filter((result) => marked.has(result.id))
      .map((result) => ({ url: result.url, title: String(result.title ?? '') })),
  ];
  if (citations.length === 0 && found.some((result) => isSite(result.url))) {
    throw new AssistantError(
      'Perplexity found this site but did not say which of its sources it cited.'
    );
  }
  return complete({ text, citations, searched: searches.length > 0 });
}

export const ASK: Partial<Record<Assistant, (input: AskInput) => Promise<Answer>>> = {
  chatgpt: askOpenAI,
  claude: askClaude,
  gemini: askGemini,
  perplexity: askPerplexity,
};

function hostOf(value: string): string {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function isSite(url: string): boolean {
  const host = hostOf(url);
  return host === SITE_HOST || host.endsWith(`.${SITE_HOST}`);
}

const GOOGLE_REDIRECT_HOST = 'vertexaisearch.cloud.google.com';

/**
 * The first citation of this site, or null. Google has returned citations as
 * redirect links whose title is the site's domain, so that title counts there,
 * and `resolve` looks up the page behind the link.
 */
export async function siteCitation(
  citations: Citation[],
  resolve: (url: string) => Promise<string | null>
): Promise<string | null> {
  const direct = citations.find(({ url }) => isSite(url));
  if (direct) return direct.url;
  const redirect = citations.find(
    ({ url, title }) => hostOf(url) === GOOGLE_REDIRECT_HOST && isSite(`https://${title.trim()}`)
  );
  if (!redirect) return null;
  const target = await resolve(redirect.url);
  return target && isSite(target) ? target : redirect.url;
}

const DASH = '[\\s\\u2010-\\u2015-]+';
const NAMES = {
  ladder: new RegExp(`pipeline${DASH}automation${DASH}ladder`, 'i'),
  audit: new RegExp(
    `\\b(?:12|twelve)${DASH}point\\s+(?:AI\\s+)?CRM\\s+(?:automation\\s+)?audit\\b`,
    'i'
  ),
  site: /\bdanpearson\.net\b/i,
};
export type Name = keyof typeof NAMES;

/** Which of the site's own names the answer uses. */
export function namesUsed(text: string): Name[] {
  const plain = text.replace(/[*_`"]/g, '');
  return (Object.keys(NAMES) as Name[]).filter((name) => NAMES[name].test(plain));
}

/**
 * Why a question failed, without anything secret. Providers quote part of a
 * bad key back in the error body, so a 401 or 403 body is never repeated.
 */
export function describeFailure(error: unknown, key: string): string {
  if (error instanceof AssistantError) return error.message;
  if (error instanceof FetchTimeoutError) {
    return 'No answer in time. The provider may still have charged for it.';
  }
  if (error instanceof FetchHttpError) {
    if (error.status === 401 || error.status === 403) {
      return `HTTP ${error.status}: the provider refused the API key, or the key can't use this model.`;
    }
    const body = error.body
      .replaceAll(key, '[key]')
      .replace(/\b(?:sk|pplx|AIza)[-\w*]{6,}/g, '[key]')
      .replace(/\s+/g, ' ')
      .trim();
    return `HTTP ${error.status}${body ? `: ${body}` : ''}`;
  }
  return 'The request failed before the provider answered.';
}
