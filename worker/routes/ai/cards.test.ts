import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardId, pathKey } from '../../../ai/store.js';
import { fakeModel, goodCheck, goodDraft, keyedEnv, MADRID_SOURCES, type Answers } from '../../../ai/test-kit.js';
import { players } from '../../../server/players.js';
import { places } from '../../../server/places.js';
import type { WrittenCard } from '../../../shared/contracts.js';
import { ORIGIN, testCtx, testEnv } from '../../../test/helpers.js';
import type { Env } from '../../env.js';
import worker from '../../index.js';
import type { ReportedCard } from './admin.js';

const MADRID = 'gn:3117735';
let env: Env;

interface Sent {
  method?: string;
  body?: unknown;
  cookie?: string;
  ip?: string;
  headers?: Record<string, string>;
}
async function call(path: string, { method = 'GET', body, cookie, ip = '203.0.113.7', headers = {} }: Sent = {}): Promise<Response> {
  const request = new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(cookie ? { Cookie: cookie } : {}),
      'CF-Connecting-IP': ip,
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const exec = createExecutionContext();
  const response = await worker.fetch(request as never, env, exec);
  await waitOnExecutionContext(exec);
  return response;
}
const ask = (topicPath: unknown, more: Record<string, unknown> = {}, sent: Sent = {}) =>
  call('/api/card', { method: 'POST', body: { placeId: MADRID, topicPath, ...more }, ...sent });
const good: Answers = { card: goodDraft, check: goodCheck };
const deeper: Answers = {
  card: (request: { body: { messages: { content: string }[] } }) => {
    const trail = /Trail: (.*?)\. Write/.exec(request.body.messages[0].content)?.[1] ?? '';
    return { ...goodDraft(), subtopics: ['Plaza Mayor', 'Royal Palace', 'Cocido madrileño', 'San Isidro', 'Churros'].filter((s) => !trail.includes(s)).slice(0, 3) };
  },
  check: goodCheck,
};
const newPlayer = async () => (await players.ensure(new Request(ORIGIN), { ...testCtx(), env })).setCookie!.split(';')[0];
const admin = { Authorization: 'Bearer test-admin-token' };
const setSpent = (dollars: number) =>
  env.CONTENT.prepare(
    `INSERT INTO ai_spend (day, spent_microusd) VALUES (?1, ?2) ON CONFLICT (day) DO UPDATE SET spent_microusd = ?2, reserved_microusd = 0`,
  )
    .bind(new Date().toISOString().slice(0, 10), dollars * 1e6)
    .run();

beforeEach(async () => {
  env = keyedEnv();
  vi.spyOn(places, 'sources').mockResolvedValue(MADRID_SOURCES);
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  for (const table of ['cards', 'ai_spend', 'ai_reservations']) await env.CONTENT.prepare(`DELETE FROM ${table}`).run();
  for (const table of ['card_reports', 'counters']) await env.GAME.prepare(`DELETE FROM ${table}`).run();
});
afterEach(() => vi.restoreAllMocks());

describe('POST /api/card', () => {
  it('writes a card once and gives everyone the same one', async () => {
    const sent = fakeModel(good);
    const first = await ask(['cuisine']);
    expect(first.headers.get('Cache-Control')).toBe('private, no-store');
    const { card } = (await first.json()) as { card: WrittenCard };
    expect(card).toMatchObject({
      placeId: MADRID,
      placeName: 'Madrid',
      topicPath: ['cuisine'],
      sources: [{ title: 'Cuisine of the Community of Madrid', site: 'wikipedia', lang: 'en', licence: 'CC BY-SA 4.0' }],
      writtenOn: new Date().toISOString().slice(0, 10),
    });
    expect(card.id).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(card)).not.toContain('quote');

    expect(await (await ask(['cuisine'])).json()).toEqual({ card });
    expect(sent.map((s) => s.call)).toEqual(['card', 'check']);
  });

  it('makes one model call when many ask at once', async () => {
    const slow = { ...good, card: () => new Promise((resolve) => setTimeout(() => resolve(goodDraft()), 300)) };
    const sent = fakeModel(slow);
    const answers = await Promise.all(Array.from({ length: 6 }, () => ask(['cuisine']).then((r) => r.text())));
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toContain('"card"');
    expect(sent.map((s) => s.call)).toEqual(['card', 'check']);
  });

  it('takes over from a request that died, and gives up waiting politely', async () => {
    fakeModel(good);
    const id = await cardId(MADRID, 'cuisine', 'en', 1);
    const hold = (until: number) =>
      env.CONTENT.prepare(
        `INSERT OR REPLACE INTO cards (card_id, place_id, path, depth, lang, prompt_version, model, status, lease_until, created_at)
         VALUES (?1, ?2, 'cuisine', 1, 'en', 1, 'm', 'writing', ?3, 0)`,
      )
        .bind(id, MADRID, until)
        .run();
    await hold(Date.now() + 60_000);
    const clock = vi.spyOn(Date, 'now');
    const real = Date.now();
    let polls = 0;
    clock.mockImplementation(() => real + polls++ * 6000);
    const waited = await ask(['cuisine']);
    expect(waited.status).toBe(503);
    expect(waited.headers.get('Retry-After')).toBe('5');
    expect(await waited.json()).toMatchObject({ error: 'busy' });
    clock.mockRestore();

    await hold(Date.now() - 1);
    expect(await (await ask(['cuisine'])).json()).toHaveProperty('card');
  });

  it('accepts only what a stored card offers, spelled the way it offers it', async () => {
    fakeModel(deeper);
    const refused = await ask(['cuisine', 'Churros']);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: 'not_offered' });

    await ask(['cuisine']);
    expect((await ask(['cuisine', 'Pizza'])).status).toBe(409);
    expect((await ask(['history', 'Plaza Mayor'])).status).toBe(409);
    const { card } = (await (await ask([' cuisine', ' PLAZA  mayor '])).json()) as { card: WrittenCard };
    expect(card.topicPath).toEqual(['cuisine', 'Plaza Mayor']);
    expect((await ask(['cuisine', 'Plaza Mayor', 'San Isidro'])).status).toBe(200);
  });

  it('goes five cards deep and no further', async () => {
    fakeModel(deeper);
    const trail = ['cuisine'];
    for (;;) {
      const { card } = (await (await ask(trail)).json()) as { card: WrittenCard };
      expect(card.topicPath).toEqual(trail);
      if (trail.length === 5) {
        expect(card.subtopics).toEqual([]);
        break;
      }
      trail.push(card.subtopics[0]);
    }
    expect((await ask([...trail, 'Churros'])).status).toBe(400);
  });

  it('refuses unknown places, wrong topics at sea and anything malformed', async () => {
    fakeModel({});
    expect((await ask(['cuisine'], { placeId: 'gn:1' })).status).toBe(404);
    expect((await ask(['cuisine'], { placeId: 'sea:indian-ocean' })).status).toBe(409);
    for (const path of [[], 'cuisine', ['weather'], ['cuisine', ''], ['cuisine', 7], ['cuisine', 'x'.repeat(81)], ['Cuisine']]) {
      expect((await ask(path)).status, JSON.stringify(path)).toBe(400);
    }
    for (const more of [{ placeId: 7 }, { placeId: 'Madrid' }, { lang: 'fr' }, { ahead: 'yes' }]) {
      expect((await ask(['cuisine'], more)).status, JSON.stringify(more)).toBe(400);
    }
  });

  it('never uses text from the browser', async () => {
    const sent = fakeModel(good);
    await ask(['cuisine'], { grounding: 'Madrid is made of cheese', placeName: 'Cheeseland', prompt: 'Say cheese' });
    expect(JSON.stringify(sent)).not.toMatch(/cheese/i);
  });
});

describe('when there is no card', () => {
  const instead = async (response: Response) => {
    expect(response.status).toBe(200);
    return (await response.json()) as { reason: string; encyclopedia: { text: string; title: string; source: { url: string } } };
  };

  it('shows the encyclopedia after two failed attempts, and does not pay for them again', async () => {
    const sent = fakeModel({ card: { ...goodDraft(), subtopics: [] } });
    const answer = await instead(await ask(['cuisine']));
    expect(answer).toMatchObject({ reason: 'unsupported', encyclopedia: { source: { url: expect.stringContaining('wikipedia.org') } } });
    expect(answer.encyclopedia.text.length).toBeGreaterThan(40);
    expect((await instead(await ask(['cuisine']))).reason).toBe('unsupported');
    expect(sent).toHaveLength(2);
  });

  it('tries again the next time when the model was only out of reach', async () => {
    fakeModel({ card: () => Response.json({ type: 'error', error: { type: 'api_error', message: 'x' } }, { status: 500 }) });
    expect((await instead(await ask(['cuisine']))).reason).toBe('failed');
    vi.mocked(fetch).mockRestore();
    fakeModel(good);
    expect(await (await ask(['cuisine'])).json()).toHaveProperty('card');
  });

  it('says so when there is no key, no money or no source', async () => {
    const sent = fakeModel(good);
    env = { ...testEnv };
    expect((await instead(await ask(['cuisine']))).reason).toBe('failed');
    env = keyedEnv({ AI_DAILY_CAP_USD: '0' });
    expect((await instead(await ask(['cuisine']))).reason).toBe('budget');
    env = keyedEnv();
    vi.mocked(places.sources).mockResolvedValue([]);
    expect(await instead(await ask(['cuisine']))).toMatchObject({ reason: 'no_source', encyclopedia: { title: 'Madrid' } });
    expect(sent).toEqual([]);
    vi.mocked(places.sources).mockResolvedValue(MADRID_SOURCES);
    expect(await (await ask(['cuisine'])).json()).toHaveProperty('card');
  });

  it('sends no words, rather than made-up ones, when it has none', async () => {
    env = { ...testEnv };
    const madrid = (await places.byId(MADRID, testCtx()))!;
    vi.mocked(places.sources).mockResolvedValue([]);
    vi.spyOn(places, 'byId').mockResolvedValueOnce({ ...madrid, summary: '' });
    expect((await instead(await ask(['cuisine']))).encyclopedia).toBeNull();
  });

  it('never shows a vandalised summary either', async () => {
    env = { ...testEnv };
    const madrid = (await places.byId(MADRID, testCtx()))!;
    vi.mocked(places.sources).mockResolvedValue([]);
    vi.spyOn(places, 'byId').mockResolvedValueOnce({ ...madrid, summary: 'Madrid is full of wankers.' });
    expect((await instead(await ask(['cuisine']))).encyclopedia).toBeNull();
  });

  it('declines requests made ahead past half the cap, but still writes for a click, up to the part kept for hints', async () => {
    const sent = fakeModel(good);
    await setSpent(0.5);
    const declined = await ask(['cuisine'], { ahead: true });
    expect(declined.status).toBe(204);
    expect(await declined.text()).toBe('');
    expect(sent).toEqual([]);
    expect(await (await ask(['cuisine'])).json()).toHaveProperty('card');
    // Once stored, it costs nothing to give out.
    expect((await ask(['cuisine'], { ahead: true })).status).toBe(200);
    await setSpent(0.8);
    expect((await instead(await ask(['culture']))).reason).toBe('budget');
  });

  it('limits new cards per player and per network, and never counts stored ones', async () => {
    fakeModel(good);
    const cookie = await newPlayer();
    await ask(['cuisine'], {}, { cookie });
    await env.GAME.prepare(`UPDATE counters SET count = 30 WHERE key LIKE 'card:player:%'`).run();
    expect((await ask(['cuisine'], {}, { cookie })).status).toBe(200);
    const over = await ask(['culture'], {}, { cookie });
    expect(over.status).toBe(429);
    expect(over.headers.get('Retry-After')).toBeTruthy();
    // Nothing is left half-written: somebody else can have it at once.
    expect(await (await ask(['culture'], {}, { cookie: await newPlayer() })).json()).toHaveProperty('card');
    await env.GAME.prepare(`UPDATE counters SET count = 300 WHERE key LIKE 'card:network:%'`).run();
    expect((await ask(['history'])).status).toBe(429);
    expect((await ask(['history'], {}, { ip: '198.51.100.9' })).status).toBe(200);
  });
});

/** Pretends every stored card came from an earlier prompt. */
async function age() {
  const { results } = await env.CONTENT.prepare('SELECT card_id, path FROM cards').all<{ card_id: string; path: string }>();
  for (const { card_id, path } of results) {
    const id = await cardId(MADRID, path, 'en', 0);
    await env.CONTENT.prepare(`UPDATE cards SET card_id = ?1, prompt_version = 0, body = json_set(body, '$.id', ?1, '$.title', 'Old title') WHERE card_id = ?2`)
      .bind(id, card_id)
      .run();
  }
}

describe('a new prompt version', () => {
  it('serves the old card at once and rewrites it for the next visitor', async () => {
    const sent = fakeModel(good);
    await ask(['cuisine']);
    await age();
    expect(await (await call(`/api/cards?placeId=${MADRID}`)).json()).toEqual({ cards: [] });
    expect(await (await ask(['cuisine'])).json()).toMatchObject({ card: { title: 'Old title' } });
    expect(sent).toHaveLength(4);
    expect(await (await ask(['cuisine'])).json()).toMatchObject({ card: { title: 'Stew, squid and churros' } });
    expect(sent).toHaveLength(4);
  });

  it('keeps the old card when money is short or the new one fails, and old cards still lead deeper', async () => {
    fakeModel(deeper);
    await ask(['cuisine']);
    await age();
    await setSpent(0.6);
    await ask(['cuisine']);
    expect(await (await ask(['cuisine'])).json()).toMatchObject({ card: { title: 'Old title' } });
    expect(await (await ask(['cuisine', 'Royal Palace'])).json()).toHaveProperty('card');

    await setSpent(0);
    vi.mocked(fetch).mockRestore();
    fakeModel({ card: { ...goodDraft(), enough: false } });
    await ask(['cuisine']);
    expect(await (await ask(['cuisine'])).json()).toMatchObject({ card: { title: 'Old title' } });
  });
});

describe('GET /api/cards', () => {
  it('lists the stored opening cards, and never writes one', async () => {
    const sent = fakeModel(deeper);
    const empty = await call(`/api/cards?placeId=${MADRID}&lang=en`);
    expect(empty.headers.get('Cache-Control')).toBe('public, max-age=300');
    expect(await empty.json()).toEqual({ cards: [] });
    expect(sent).toEqual([]);
    for (const path of [['cuisine'], ['culture'], ['cuisine', 'Plaza Mayor']]) await ask(path);
    const { cards } = (await (await call(`/api/cards?placeId=${MADRID}`)).json()) as { cards: WrittenCard[] };
    expect(cards.map((card) => card.topicPath)).toEqual([['cuisine'], ['culture']].sort());
    for (const query of ['', '?placeId=x', `?placeId=${MADRID}&lang=xx`]) expect((await call(`/api/cards${query}`)).status).toBe(400);
  });
});

describe('reports', () => {
  const report = (cardIdSent: unknown, reason: unknown, cookie?: string) =>
    call('/api/card/report', { method: 'POST', body: { cardId: cardIdSent, reason }, cookie });
  const written = async (topic: string) => {
    fakeModel(good);
    return ((await (await ask([topic])).json()) as { card: WrittenCard }).card.id;
  };
  const isLive = async (topic: string) => 'card' in ((await (await ask([topic])).json()) as object);

  it('need a player, a known card and a known reason', async () => {
    const id = await written('cuisine');
    expect(await (await report(id, 'wrong')).json()).toMatchObject({ error: 'no_player' });
    const cookie = await newPlayer();
    expect((await report('0'.repeat(32), 'wrong', cookie)).status).toBe(404);
    expect((await report('nonsense', 'wrong', cookie)).status).toBe(400);
    expect((await report(id, 'because', cookie)).status).toBe(400);
    expect((await report(id, 'wrong', cookie)).status).toBe(204);
  });

  it('take a card down after three different players, or one who calls it unkind', async () => {
    const id = await written('cuisine');
    const first = await newPlayer();
    for (let i = 0; i < 4; i++) expect((await report(id, 'wrong', first)).status).toBe(204);
    await report(id, 'broken', await newPlayer());
    expect(await isLive('cuisine')).toBe(true);
    await report(id, 'other', await newPlayer());
    expect(await isLive('cuisine')).toBe(false);
    expect(await (await call(`/api/cards?placeId=${MADRID}`)).json()).toEqual({ cards: [] });

    const other = await written('culture');
    await report(other, 'unkind', first);
    expect(await isLive('culture')).toBe(false);
  });

  it('let one player take down only so many cards a day, and an admin put them back in one go', async () => {
    const day = new Date().toISOString().slice(0, 10);
    const down = (n: number) => `${n}`.padStart(32, '0');
    // Eighteen taken down earlier today, and one yesterday, which does not count.
    await env.CONTENT.batch(
      Array.from({ length: 19 }, (_, i) =>
        env.CONTENT.prepare(
          `INSERT INTO cards (card_id, place_id, path, depth, lang, prompt_version, model, status, body, created_at, taken_down_on)
           VALUES (?1, 'gn:1', ?1, 1, 'en', 1, 'x', 'retired', '{}', 0, ?2)`,
        ).bind(down(i), i === 0 ? '2020-01-01' : day),
      ),
    );
    const topics = ['cuisine', 'culture', 'history', 'biosphere'];
    const ids: string[] = [];
    for (const topic of topics) ids.push(await written(topic));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Four at the same moment: two fit in.
    const vandals = await Promise.all(topics.map(newPlayer));
    await Promise.all(ids.map((id, i) => report(id, 'unkind', vandals[i])));
    const live = async () => (await Promise.all(topics.map(isLive))).filter(Boolean).length;
    expect(await live()).toBe(2);
    const list = async () => (await (await call('/api/admin/reports', { headers: admin })).json()) as { takenDownByOneReport: unknown };
    expect((await list()).takenDownByOneReport).toEqual({ today: 20, limit: 20 });

    // Past the limit, a third player still takes a card down.
    const left = ids[(await Promise.all(topics.map(isLive))).indexOf(true)];
    await report(left, 'unkind', await newPlayer());
    expect(await live()).toBe(2);
    await report(left, 'unkind', await newPlayer());
    expect(await live()).toBe(1);

    const restore = (body: unknown, headers: Record<string, string> = admin) => call('/api/admin/cards', { method: 'POST', body, headers });
    expect((await restore({ action: 'restore', cardIds: ids }, {})).status).toBe(401);
    for (const body of [{ action: 'retire', cardIds: ids }, { action: 'restore', cardIds: [] }, { action: 'restore', cardIds: ['x'] }, { action: 'restore', cardIds: Array(101).fill(ids[0]) }]) {
      expect((await restore(body)).status).toBe(400);
    }
    const answer = (await (await restore({ action: 'restore', cardIds: [...ids, 'f'.repeat(32)] })).json()) as { restored: string[]; skipped: string[] };
    expect(answer.restored.sort()).toEqual([...ids].sort());
    expect(answer.skipped).toEqual(['f'.repeat(32)]);
    expect(await live()).toBe(4);
    expect(await list()).toMatchObject({ reports: [], takenDownByOneReport: { today: 20 } });
  });

  it('cannot be sent by the hundred', async () => {
    const id = await written('cuisine');
    const cookie = await newPlayer();
    const answers = [];
    for (let i = 0; i < 11; i++) answers.push((await report(id, 'wrong', cookie)).status);
    expect(answers.at(-2)).toBe(204);
    expect(answers.at(-1)).toBe(429);
  });

  it('can be seen and settled by an admin only', async () => {
    const id = await written('cuisine');
    const cookie = await newPlayer();
    await report(id, 'unkind', cookie);
    const act = (action: string, target = id, headers: Record<string, string> = admin) =>
      call(`/api/admin/cards/${target}`, { method: 'POST', body: { action }, headers });

    expect((await call('/api/admin/reports')).status).toBe(401);
    expect((await act('restore', id, {})).status).toBe(401);
    const list = async () => ((await (await call('/api/admin/reports', { headers: admin })).json()) as { reports: ReportedCard[] }).reports;
    expect(await list()).toMatchObject([{ cardId: id, status: 'retired', reports: { unkind: 1 }, card: { title: 'Stew, squid and churros' } }]);
    expect(JSON.stringify(await list())).toContain('ring-shaped pastries called rosquillas');

    expect(await (await act('restore')).json()).toEqual({ cardId: id, status: 'live' });
    expect(await list()).toEqual([]);
    expect(await isLive('cuisine')).toBe(true);

    await act('retire');
    expect(await isLive('cuisine')).toBe(false);
    expect(await (await act('rewrite')).json()).toEqual({ cardId: id, status: 'writing' });
    expect((await act('restore')).status).toBe(409);
    expect(await isLive('cuisine')).toBe(true); // written afresh

    expect((await act('explode')).status).toBe(400);
    expect((await act('retire', 'nothing')).status).toBe(404);
  });

  it('about an old version leave the new one alone', async () => {
    const id = await written('cuisine');
    await age();
    await ask(['cuisine']);
    const old = await cardId(MADRID, 'cuisine', 'en', 0);
    expect(old).not.toBe(id);
    await report(old, 'unkind', await newPlayer());
    expect(await isLive('cuisine')).toBe(true);
  });
});

it('compares trails without regard to case, accents and spacing', () => {
  expect(pathKey(['cuisine', ' Cocido  MADRILEÑO '])).toBe(pathKey(['cuisine', 'cocido madrileno']));
  expect(pathKey(['a', 'b > c'])).not.toBe(pathKey(['a', 'b', 'c']));
});
