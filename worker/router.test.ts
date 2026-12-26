import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { privateJson, readObject } from '../server/http.js';
import type { Route } from '../server/modules.js';
import { testEnv, Visitor } from '../test/helpers.js';
import { createRouter } from './router.js';
import { upstream } from '../server/upstream.js';

const routes: Route[] = [
  { method: 'GET', path: '/api/things/:id/open', handler: async (_r, ctx) => privateJson(ctx.params) },
  { method: 'GET', path: '/api/pictures/:id.svg', handler: async (_r, ctx) => privateJson(ctx.params) },
  { method: 'POST', path: '/api/things', handler: async (request) => privateJson(await readObject(request)) },
  { method: 'GET', path: '/api/bare', handler: async () => new Response('hello') },
  {
    method: 'GET',
    path: '/api/careless',
    handler: async () => new Response('', { headers: { 'Cache-Control': 'public, max-age=60', 'Set-Cookie': 'a=1' } }),
  },
  {
    method: 'GET',
    path: '/api/drawing',
    handler: async () => new Response('', { headers: { 'Content-Security-Policy': "default-src 'self'" } }),
  },
  { method: 'GET', path: '/api/broken', handler: async () => { throw new Error('secret detail'); } },
];
const handle = createRouter(routes);
const call = (path: string, init?: RequestInit) =>
  handle(new Request(`https://idig.test${path}`, init), testEnv, { waitUntil: () => {} });
const json = { 'Content-Type': 'application/json' };

describe('router', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reads parameters from the path', async () => {
    expect(await (await call('/api/things/abc%20d/open')).json()).toEqual({ id: 'abc d' });
    expect(await (await call('/api/pictures/x1.svg')).json()).toEqual({ id: 'x1' });
  });

  it('answers unknown paths, methods and broken escapes in the agreed shape', async () => {
    const missing = await call('/api/nothing');
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: 'not_found', message: expect.any(String) });
    expect((await call('/api/things')).status).toBe(405);
    expect((await call('/api/things/%E0%A4%A/open')).status).toBe(400);
  });

  it('hides what went wrong inside a handler', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await call('/api/broken');
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('secret detail');
  });

  it('refuses requests from other sites, bodies that are not JSON, and large bodies', async () => {
    const post = (headers: Record<string, string>, body: string) => call('/api/things', { method: 'POST', headers, body });
    expect((await post({ ...json, Origin: 'https://evil.test' }, '{}')).status).toBe(403);
    expect((await post({ ...json, 'Sec-Fetch-Site': 'cross-site' }, '{}')).status).toBe(403);
    expect((await post({ 'Content-Type': 'text/plain' }, '{}')).status).toBe(400);
    expect((await post(json, '{oops')).status).toBe(400);
    expect((await post(json, '[1]')).status).toBe(400);
    expect((await post(json, JSON.stringify({ a: 'x'.repeat(17_000) }))).status).toBe(400);
    expect(await (await post({ ...json, Origin: 'https://idig.test' }, '{"a":1}')).json()).toEqual({ a: 1 });
  });

  it('puts the same headers on every answer, and keeps private what a route forgot to mark', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const path of ['/api/things/a/open', '/api/nothing', '/api/broken']) {
      const { headers } = await call(path);
      expect(headers.get('X-Content-Type-Options'), path).toBe('nosniff');
      expect(headers.get('Content-Security-Policy'), path).toContain("default-src 'none'");
      expect(headers.get('Cache-Control'), path).toBe('private, no-store');
    }
    expect((await call('/api/bare')).headers.get('Cache-Control')).toBe('private, no-store');
    // Cloudflare stores public answers for everyone, so one with a cookie must never be public.
    expect((await call('/api/careless')).headers.get('Cache-Control')).toBe('private, no-store');
    expect((await call('/api/drawing')).headers.get('Content-Security-Policy')).toBe("default-src 'self'");
  });

  it('counts and logs its own failures, without what they said', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((line) => lines.push(line));
    const work: Promise<unknown>[] = [];
    await handle(new Request('https://idig.test/api/broken'), testEnv, { waitUntil: (job) => work.push(job) });
    await Promise.all(work);
    expect(JSON.parse(lines[0])).toMatchObject({ event: 'api.failed', route: '/api/broken', code: 'crash', error: 'Error' });
    expect(lines[0]).not.toContain('secret detail');
    const row = await testEnv.CONTENT.prepare("SELECT count FROM error_counts WHERE route = '/api/broken'").first();
    expect(row).toMatchObject({ count: expect.any(Number) });
  });

  it('turns away a flood from one network', async () => {
    // Stands in for Cloudflare's limiter, which counts by the clock. The real threshold is checked in config.test.ts.
    const seen = new Map<string, number>();
    const FLOOD: RateLimit = {
      limit: async ({ key }) => {
        seen.set(key, (seen.get(key) ?? 0) + 1);
        return { success: seen.get(key)! <= 3 };
      },
    };
    const from = (ip: string) =>
      handle(new Request('https://idig.test/api/things/a/open', { headers: { 'CF-Connecting-IP': ip } }), { ...testEnv, FLOOD }, { waitUntil: () => {} });
    for (let i = 0; i < 3; i++) expect((await from('198.51.100.9')).status).toBe(200);
    const refused = await from('198.51.100.9');
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('10');
    expect((await from('198.51.100.10')).status).toBe(200);
    // Cloudflare is never handed the address itself.
    expect([...seen.keys()].join()).not.toContain('198.51.100');
  });

  it('answers HEAD without a body', async () => {
    const response = await call('/api/things/a/open', { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
  });
});

describe('the assembled worker', () => {
  // Names come from our own database. Wikimedia only adds words and photos, and here it has none.
  beforeEach(() => void vi.spyOn(upstream, 'fetchJson').mockResolvedValue(null));
  afterEach(() => vi.restoreAllMocks());

  it('names a place and the coast nearest the middle of the ocean', async () => {
    const visitor = new Visitor();
    const place = await visitor.get('/api/place?lat=40.4&lon=-3.7');
    expect(place.headers.get('Cache-Control')).toBe('public, max-age=86400');
    expect(await place.json()).toMatchObject({ place: { placeId: 'gn:3117735', name: 'Madrid' }, thin: false });
    expect(await (await visitor.get('/api/coast?lat=-43&lon=91')).json()).toMatchObject({ place: { isOcean: false } });
    expect((await visitor.get('/api/coast?lat=40.4&lon=-3.7')).status).toBe(409);
    expect((await visitor.get('/api/place?lat=100&lon=0')).status).toBe(400);
    expect((await visitor.get('/api/place?lat=&lon=')).status).toBe(400);
  });
});
