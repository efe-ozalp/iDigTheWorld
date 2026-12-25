import { vi } from 'vitest';
import type { SourceText } from '../server/modules.js';
import { testEnv } from '../test/helpers.js';
import type { Env } from '../worker/env.js';
import type { CardDraft, CheckResult } from './prompts/card-v1.js';
import { cardPrompt, hintPrompt } from './prompts/index.js';

/** Only for tests: a stand-in for the Anthropic API, and one good card to change in each test. */

export type Call = 'card' | 'check' | 'hints' | 'hint-check' | 'guess' | 'other';

export interface SentRequest {
  call: Call;
  headers: Headers;
  body: {
    model: string;
    max_tokens: number;
    system?: string;
    messages: { role: string; content: string }[];
    output_config: { effort: string; format?: { type: string; schema: unknown } };
  } & Record<string, unknown>;
}

const CALLS = new Map<string, Call>([
  [cardPrompt.write.system, 'card'],
  [cardPrompt.check.system, 'check'],
  [hintPrompt.write.system, 'hints'],
  [hintPrompt.check.system, 'hint-check'],
  [hintPrompt.guess.system, 'guess'],
]);

export const USAGE = { input_tokens: 5000, output_tokens: 900, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

/** The API's answer around a text or a JSON value. */
export const message = (content: unknown, extra: Record<string, unknown> = {}): Response =>
  Response.json({
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'test',
    // Current models often think first, so the answer is not the first block.
    content: [
      { type: 'thinking', thinking: '', signature: 'x' },
      { type: 'text', text: typeof content === 'string' ? content : JSON.stringify(content) },
    ],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: USAGE,
    ...extra,
  });

export type Answers = Partial<Record<Call, unknown | ((request: SentRequest, count: number) => unknown)>>;

/** Answers every model call made through fetch. A value is sent as JSON; a function may return a value, a Response or throw. */
export function fakeModel(answers: Answers): SentRequest[] {
  const sent: SentRequest[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith('https://api.anthropic.com/v1/messages')) throw new Error(`Unexpected request to ${new URL(url).host}`);
    const body = JSON.parse(String(init?.body)) as SentRequest['body'];
    const request: SentRequest = { call: CALLS.get(body.system ?? '') ?? 'other', headers: new Headers(init?.headers), body };
    sent.push(request);
    const answer = answers[request.call];
    const value = typeof answer === 'function' ? await answer(request, sent.filter((r) => r.call === request.call).length) : answer;
    if (value === undefined) throw new Error(`No answer prepared for "${request.call}"`);
    return value instanceof Response ? value : message(value);
  });
  return sent;
}

/** The test environment with a key, so the fake model is asked. */
export const keyedEnv = (more: Partial<Env> = {}): Env => ({ ...testEnv, ANTHROPIC_API_KEY: 'test-key', ...more });

export const source = (title: string, body: string): SourceText => ({
  title,
  url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`,
  site: 'wikipedia',
  lang: 'en',
  licence: 'CC BY-SA 4.0',
  body,
});

export const MADRID_SOURCES: SourceText[] = [
  source(
    'Madrid',
    `Madrid (Spanish: Madrid) is the capital and most populous city of Spain. It lies on the river Manzanares in the central part of the Iberian Peninsula at about 650 metres above mean sea level.
The climate has cool winters and hot summers, with little rain.
The Royal Palace was built between 1738 and 1755 on the site of an old fortress that burned down on Christmas Eve 1734.`,
  ),
  source(
    'Cuisine of the Community of Madrid',
    `Cocido madrileño is a stew of chickpeas, vegetables and pork, eaten above all in winter. It is served in two or three courses, beginning with the broth.
The bocadillo de calamares, a sandwich of fried squid, is sold in the bars around the Plaza Mayor.
On 15 May, the feast of San Isidro, bakeries sell ring-shaped pastries called rosquillas.
Churros dipped in thick hot chocolate have been served at the Chocolatería San Ginés since 1894.`,
  ),
];

export const goodDraft = (): CardDraft => ({
  enough: true,
  title: 'Stew, squid and churros',
  hook: {
    text: 'In Madrid a winter lunch may come in stages. First you drink the broth of a stew, then you eat the chickpeas, vegetables and pork that flavoured it.',
    source: 2,
    quote: 'It is served in two or three courses, beginning with the broth.',
  },
  facts: [
    {
      text: 'The bars around the Plaza Mayor sell the bocadillo de calamares, a sandwich filled with fried squid.',
      source: 2,
      quote: 'The bocadillo de calamares, a sandwich of fried squid, is sold in the bars around the Plaza Mayor.',
    },
    {
      text: 'On 15 May, the feast of San Isidro, bakeries sell ring-shaped pastries that are called rosquillas.',
      source: 2,
      quote: 'On 15 May, the feast of San Isidro, bakeries sell ring-shaped pastries called rosquillas.',
    },
    {
      text: 'The Chocolatería San Ginés has served churros, dipped in thick hot chocolate, since 1894.',
      source: 2,
      quote: 'Churros dipped in thick hot chocolate have been served at the Chocolatería San Ginés since 1894.',
    },
  ],
  subtopics: ['Cocido madrileño', 'San Isidro', 'Churros'],
});

export const goodCheck = (): CheckResult => ({
  claims: ['introduction', 'fact 1', 'fact 2', 'fact 3'].map((id) => ({ id, supported: true, problem: '' })),
  suitable_for_children: true,
  concern: '',
});
