import { evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testCtx, testEnv } from '../test/helpers.js';
import { fetchPicture, upstream } from './upstream.js';

const ARTICLE = 'https://en.wikipedia.org/api/rest_v1/page/summary/Madrid';
const ctx = { ...testCtx(), env: { ...testEnv, CONTACT: 'https://idig.test/contact' } };
const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);
const governor = () => testEnv.GOVERNOR.getByName('wikimedia');

let calls: { url: string; headers: Headers }[];
/** Stands in for Wikimedia. Each answer is used once; the last one is used for every call after it. */
function wikimedia(...answers: ((url: string) => Response | Promise<Response>)[]) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    calls.push({ url, headers: new Headers(init?.headers) });
    const answer = answers.length > 1 ? answers.shift()! : answers[0];
    const given = answer(url);
    const slow = new Promise<never>((_, fail) => init?.signal?.addEventListener('abort', () => fail(init.signal!.reason)));
    return Promise.race([given, slow]);
  });
}

beforeEach(async () => {
  calls = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await runInDurableObject(governor(), (_queue, state) => state.storage.deleteAll());
  await evictDurableObject(governor());
});
afterEach(() => vi.restoreAllMocks());

describe('fetchJson', () => {
  it('returns the answer, and says who is asking', async () => {
    wikimedia(() => json({ title: 'Madrid' }));
    expect(await upstream.fetchJson(ARTICLE, 2000, ctx)).toEqual({ title: 'Madrid' });
    expect(calls[0].headers.get('User-Agent')).toBe('iDigTheWorld/1.0 (https://idig.test/contact)');
  });

  it('calls nobody but Wikimedia, and only over https', async () => {
    wikimedia(() => json({}));
    const refused = [
      'http://en.wikipedia.org/a',
      'https://evil.test/a',
      'https://wikipedia.org.evil.test/a',
      'https://evilwikipedia.org/a',
      'https://en.wikipedia.org@evil.test/a',
      'https://user:pass@en.wikipedia.org/a',
      'https://en.wikipedia.org:8443/a',
      'https://127.0.0.1/a',
      'not an address',
    ];
    for (const url of refused) expect(await upstream.fetchJson(url, 2000, ctx), url).toBeNull();
    expect(calls).toEqual([]);
  });

  it('follows a redirect within Wikimedia, and refuses one that leaves', async () => {
    const to = (Location: string) => () => new Response(null, { status: 302, headers: { Location } });
    wikimedia(to('/api/rest_v1/page/summary/Madrid_(city)'), () => json({ ok: 1 }));
    expect(await upstream.fetchJson(ARTICLE, 2000, ctx)).toEqual({ ok: 1 });
    expect(calls[1].url).toBe('https://en.wikipedia.org/api/rest_v1/page/summary/Madrid_(city)');

    calls = [];
    wikimedia(to('https://evil.test/'), () => json({ stolen: 1 }));
    expect(await upstream.fetchJson(ARTICLE, 2000, ctx)).toBeNull();
    expect(calls).toHaveLength(1);

    calls = [];
    wikimedia(to(ARTICLE));
    expect(await upstream.fetchJson(ARTICLE, 2000, ctx)).toBeNull();
    expect(calls.length).toBeLessThanOrEqual(4);
  });

  it('gives null for an error, for text that is not JSON, and for an answer that is far too big', async () => {
    wikimedia(() => new Response('no such page', { status: 404 }));
    expect(await upstream.fetchJson(ARTICLE, 2000, ctx)).toBeNull();
    wikimedia(() => new Response('You are making too many requests'));
    expect(await upstream.fetchJson(ARTICLE, 2000, ctx)).toBeNull();
    wikimedia(() => new Response('"' + 'x'.repeat(9 * 1024 * 1024) + '"'));
    expect(await upstream.fetchJson(ARTICLE, 4000, ctx)).toBeNull();
    wikimedia(() => { throw new TypeError('connection lost'); });
    expect(await upstream.fetchJson(ARTICLE, 2000, ctx)).toBeNull();
  });

  it('gives up on a slow answer in the time allowed', async () => {
    wikimedia(() => new Promise(() => {}));
    const started = Date.now();
    expect(await upstream.fetchJson(ARTICLE, 300, ctx)).toBeNull();
    expect(Date.now() - started).toBeLessThan(900);
  });

  it('waits as long as it is told to after a refusal, then tries once more', async () => {
    const refuse = (seconds: string) => () => new Response('slow down', { status: 429, headers: { 'Retry-After': seconds } });
    wikimedia(refuse('1'), () => json({ ok: 1 }));
    const started = Date.now();
    expect(await upstream.fetchJson(ARTICLE, 4000, ctx)).toEqual({ ok: 1 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(990);

    calls = [];
    wikimedia(refuse('120'), () => json({ ok: 1 }));
    const asked = Date.now();
    expect(await upstream.fetchJson(ARTICLE, 4000, ctx)).toBeNull();
    expect(Date.now() - asked).toBeLessThan(900);
    // Nobody else is let through in the meantime, even after the queue has been asleep.
    await evictDurableObject(governor());
    expect(await upstream.fetchJson(ARTICLE, 4000, ctx)).toBeNull();
    expect(calls).toHaveLength(1);
    const status = await governor().status();
    expect(Date.parse(status.pausedUntil!) - Date.now()).toBeGreaterThan(110_000);
    expect(status.today.refused).toBeGreaterThanOrEqual(1);
  });

  it('never stays quiet for more than an hour, whatever it is told', async () => {
    wikimedia(() => new Response('go away', { status: 429, headers: { 'Retry-After': '31536000' } }));
    expect(await upstream.fetchJson(ARTICLE, 1000, ctx)).toBeNull();
    const { pausedUntil } = await governor().status();
    const pause = Date.parse(pausedUntil!) - Date.now();
    expect(pause).toBeGreaterThan(59 * 60_000);
    expect(pause).toBeLessThanOrEqual(60 * 60_000);
  });

  it('is null, not an error, when the queue itself is broken', async () => {
    wikimedia(() => json({}));
    const broken = { getByName: () => ({ acquire: async () => { throw new Error('gone'); } }) };
    const env = { ...ctx.env, GOVERNOR: broken as unknown as typeof testEnv.GOVERNOR };
    expect(await upstream.fetchJson(ARTICLE, 500, { ...ctx, env })).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe('the queue', () => {
  it('never has more than three calls going at once', async () => {
    let going = 0;
    let most = 0;
    wikimedia(async () => {
      most = Math.max(most, ++going);
      await new Promise((resolve) => setTimeout(resolve, 60));
      going -= 1;
      return json({});
    });
    const answers = await Promise.all(Array.from({ length: 9 }, () => upstream.fetchJson(ARTICLE, 4000, ctx)));
    expect(answers).toEqual(Array(9).fill({}));
    expect(most).toBe(3);
  });

  it('keeps to the allowed pace, and says no at once when there is no room in time', async () => {
    wikimedia(() => json({}));
    const started = Date.now();
    // Ten may go straight away, then two a second. Within 1.6 seconds that leaves room for about three more.
    const answers = await Promise.all(Array.from({ length: 30 }, () => upstream.fetchJson(ARTICLE, 1600, ctx)));
    const answered = answers.filter((answer) => answer !== null).length;
    expect(answered).toBeGreaterThanOrEqual(11);
    expect(answered).toBeLessThanOrEqual(13);
    expect(calls).toHaveLength(answered);
    expect(Date.now() - started).toBeLessThan(2200);
  });

  it('takes a turn back from a caller that vanished', async () => {
    const turns = await Promise.all([1, 2, 3].map(() => governor().acquire(50)));
    expect(turns.every((turn) => turn !== null)).toBe(true);
    expect(await governor().acquire(200)).toBeNull();
    expect(await governor().acquire(3000)).not.toBeNull();
  });

  it('sets no timer while nobody waits, so it can fall asleep', async () => {
    const turn = await governor().acquire(1000);
    await governor().release(turn!, { kind: 'answered' });
    expect(await governor().status()).toMatchObject({ inFlight: 0, waiting: 0, pausedUntil: null });
  });
});

describe('fetchPicture', () => {
  it('returns a picture, and nothing that is not one or is too big', async () => {
    const file = 'https://upload.wikimedia.org/a.jpg';
    const answer = (type: string) => () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': type } });
    wikimedia(answer('image/jpeg'));
    expect(await fetchPicture(file, 10, 2000, ctx)).toEqual({ type: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) });
    expect(await fetchPicture(file, 2, 2000, ctx)).toBeNull();
    wikimedia(answer('text/html'));
    expect(await fetchPicture(file, 10, 2000, ctx)).toBeNull();
  });
});
