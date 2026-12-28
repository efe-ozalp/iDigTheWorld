import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CardResponse, WrittenCard } from '../../shared/contracts';
import type { Place } from '../../shared/types';

const MADRID: Place = {
  placeId: 'gn:3117735',
  name: 'Madrid',
  country: 'Spain',
  lat: 40.4,
  lon: -3.7,
  isOcean: false,
  summary: 'Madrid is the capital and most populous city of Spain. It lies on the River Manzanares in the centre of the country.',
  summaryUrl: 'https://en.wikipedia.org/wiki/Madrid',
  photoUrl: '',
  photoCredit: '',
};

const card = (...topicPath: string[]): WrittenCard => ({
  id: 'a'.repeat(32),
  placeId: MADRID.placeId!,
  placeName: 'Madrid',
  topicPath,
  title: `About ${topicPath.at(-1)}`,
  hook: 'A hook.',
  facts: ['One.', 'Two.', 'Three.'],
  subtopics: ['San Isidro', 'Las Ventas'],
  sources: [{ title: 'Madrid', url: 'https://en.wikipedia.org/wiki/Madrid', site: 'wikipedia', lang: 'en', licence: 'CC BY-SA 4.0' }],
  writtenOn: '2026-12-25',
});

interface Call {
  path: string;
  cache?: string;
  body: { topicPath?: string[]; ahead?: boolean } | null;
}
type Answer = Response | Promise<Response>;
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

let calls: Call[];
let answer: (call: Call) => Answer;
let storage: Map<string, string>;
let ai: typeof import('./ai');

/** Lets everything that is ready to run, run. */
const settle = () => vi.advanceTimersByTimeAsync(0);
const posts = () => calls.filter((call) => call.path === '/api/card').map(({ body }) => [body!.topicPath!.join('/'), body!.ahead === true]);

beforeEach(async () => {
  vi.useFakeTimers();
  calls = [];
  answer = ({ path }) => (path.startsWith('/api/cards') ? json({ cards: [] }) : json({ error: 'unavailable' }, 500));
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const call: Call = { path, cache: init.cache, body: init.body ? JSON.parse(String(init.body)) : null };
    calls.push(call);
    return answer(call);
  });
  storage = new Map([
    ['idig:card:v2:madrid/spain/history', '{}'],
    ['idig:passport:v1', '[]'],
  ]);
  // Object.keys() on the real thing lists what is stored, so the stand-in keeps its items as properties too.
  const shelf: Record<string, unknown> = Object.fromEntries(storage);
  Object.defineProperty(shelf, 'removeItem', { value: (key: string) => (storage.delete(key), delete shelf[key]) });
  vi.stubGlobal('localStorage', shelf);
  vi.resetModules();
  ai = await import('./ai');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('cards once kept in this browser are cleared, and the passport is not', () => {
  expect([...storage.keys()]).toEqual(['idig:passport:v1']);
});

test('stored opening cards are fetched first, and only the missing ones are asked for ahead', async () => {
  answer = ({ path, body }) => (path.startsWith('/api/cards') ? json({ cards: [card('history')] }) : json({ card: card(...body!.topicPath!) }));
  ai.prefetchCards(MADRID, ['history', 'cuisine'], '');
  await settle();
  expect(calls[0].path).toBe('/api/cards?placeId=gn%3A3117735');
  expect(posts()).toEqual([['cuisine', true]]);

  expect(await ai.getCard(MADRID, ['history'], '')).toEqual({ kind: 'card', card: card('history') });
  expect(await ai.getCard(MADRID, ['cuisine'], '')).toEqual({ kind: 'card', card: card('cuisine') });
  expect(posts()).toHaveLength(1);
});

test('a click waits for the request made ahead of it', async () => {
  let finish!: (response: Response) => void;
  answer = ({ path }) => (path.startsWith('/api/cards') ? json({ cards: [] }) : new Promise((resolve) => (finish = resolve)));
  ai.prefetchCards(MADRID, ['cuisine'], '');
  await settle();
  const clicked = ai.getCard(MADRID, ['cuisine'], '');
  await settle();
  finish(json({ card: card('cuisine') }));
  expect((await clicked).kind).toBe('card');
  expect(posts()).toEqual([['cuisine', true]]);
});

test('a click asks again when the request made ahead was declined', async () => {
  answer = ({ path, body }) =>
    path.startsWith('/api/cards') ? json({ cards: [] }) : body!.ahead ? new Response(null, { status: 204 }) : json({ card: card('cuisine') });
  ai.prefetchCards(MADRID, ['cuisine'], '');
  await settle();
  expect((await ai.getCard(MADRID, ['cuisine'], '')).kind).toBe('card');
  expect(posts()).toEqual([
    ['cuisine', true],
    ['cuisine', false],
  ]);
});

test('a click before the stored cards have come leaves nothing to ask for ahead', async () => {
  answer = ({ path, body }) => (path.startsWith('/api/cards') ? json({ cards: [] }) : json({ card: card(...body!.topicPath!) }));
  ai.prefetchCards(MADRID, ['cuisine'], '');
  expect((await ai.getCard(MADRID, ['cuisine'], '')).kind).toBe('card');
  expect(posts()).toEqual([['cuisine', false]]);
});

test('two askers in one browser share one request', async () => {
  answer = () => json({ card: card('history') });
  const [a, b] = await Promise.all([ai.getCard(MADRID, ['history'], ''), ai.getCard(MADRID, ['history'], '')]);
  expect(a).toEqual(b);
  expect(posts()).toHaveLength(1);
});

test('waits and asks once more when somebody else’s card is nearly done', async () => {
  answer = () => (posts().length === 1 ? json({ error: 'busy' }, 503, { 'Retry-After': '5' }) : json({ card: card('history') }));
  const asked = ai.getCard(MADRID, ['history'], '');
  await vi.advanceTimersByTimeAsync(4900);
  expect(posts()).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(200);
  expect((await asked).kind).toBe('card');
});

test('nobody waits longer than 25 seconds, and a late card is there the next time', async () => {
  let finish!: (response: Response) => void;
  answer = ({ path }) => (path.startsWith('/api/cards') ? json({ cards: [] }) : new Promise((resolve) => (finish = resolve)));
  ai.prefetchCards(MADRID, ['history'], '');
  await vi.advanceTimersByTimeAsync(3000);
  let shown: unknown;
  void ai.getCard(MADRID, ['history'], '').then((result) => (shown = result));
  await vi.advanceTimersByTimeAsync(20_000);
  // The request made ahead is declined, so another one starts. The clock does not start again.
  finish(new Response(null, { status: 204 }));
  await vi.advanceTimersByTimeAsync(4900);
  expect(posts()).toEqual([
    ['history', true],
    ['history', false],
  ]);
  expect(shown).toBeUndefined();
  await vi.advanceTimersByTimeAsync(200);
  expect(shown).toMatchObject({ kind: 'summary' });

  finish(json({ card: card('history') }));
  await settle();
  expect((await ai.getCard(MADRID, ['history'], '')).kind).toBe('card');
  expect(posts()).toHaveLength(2);
});

test('an encyclopedia card is passed on as what it is, and asked for again next time', async () => {
  const encyclopedia = { placeId: MADRID.placeId!, topicPath: ['history'], title: 'Madrid', text: 'The words.', source: card('history').sources[0] };
  answer = () => json({ encyclopedia, reason: 'failed' } satisfies CardResponse);
  expect(await ai.getCard(MADRID, ['history'], '')).toEqual({ kind: 'encyclopedia', card: encyclopedia });
  await ai.getCard(MADRID, ['history'], '');
  expect(posts()).toHaveLength(2);
});

test.each([
  ['is not offered', () => json({ error: 'not_offered' }, 409)],
  ['is one too many', () => json({ error: 'rate_limited' }, 429, { 'Retry-After': '600' })],
  ['finds a server without a word about the place', () => json({ encyclopedia: null, reason: 'no_source' } satisfies CardResponse)],
  ['meets a dead server', () => Promise.reject(new Error('down'))],
  ['is answered with a web page', () => new Response('<!doctype html>', { status: 200 })],
  ['is answered with half a card', () => json({ card: { ...card('history'), facts: ['One.'] } })],
  ['is answered with a card that links to a script', () => json({ card: { ...card('history'), sources: [{ ...card('history').sources[0], url: 'javascript:alert(1)' }] } })],
])('shows the place’s summary when a request %s', async (_, reply) => {
  answer = reply;
  expect(await ai.getCard(MADRID, ['history'], '')).toEqual({ kind: 'summary', text: MADRID.summary, url: MADRID.summaryUrl });
});

test('with no words anywhere, it says nothing instead of putting words in the encyclopedia’s mouth', async () => {
  answer = () => json({ encyclopedia: null, reason: 'no_source' } satisfies CardResponse);
  expect(await ai.getCard({ ...MADRID, summary: '' }, ['history'], '')).toEqual({ kind: 'summary', text: '' });
});

test('a place the server never saw makes no request at all', async () => {
  const unknown: Place = { ...MADRID, placeId: undefined };
  ai.prefetchCards(unknown, ['history'], '');
  expect((await ai.getCard(unknown, ['history'], 'Some text about the place, from the encyclopedia.')).kind).toBe('summary');
  expect(calls).toEqual([]);
});

test('a reported card is forgotten, so its replacement is fetched', async () => {
  answer = ({ path }) => (path === '/api/card/report' ? new Response(null, { status: 204 }) : json({ card: card('history') }));
  await ai.getCard(MADRID, ['history'], '');
  expect(await ai.reportCard(card('history'), 'wrong')).toBe('sent');
  expect(calls.at(-2)!.body).toEqual({ cardId: 'a'.repeat(32), reason: 'wrong' });
  // The list it came in is fetched past the browser's own copy, which may be five minutes old.
  expect(calls.at(-1)).toMatchObject({ path: '/api/cards?placeId=gn%3A3117735', cache: 'reload' });
  await ai.getCard(MADRID, ['history'], '');
  expect(posts()).toHaveLength(2);

  answer = () => json({ error: 'no_player' }, 401);
  expect(await ai.reportCard(card('history'), 'wrong')).toBe('no_player');
  answer = () => json({ error: 'rate_limited' }, 429);
  expect(await ai.reportCard(card('history'), 'wrong')).toBe('failed');
});
