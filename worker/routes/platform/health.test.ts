import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testCtx, testEnv, Visitor } from '../../../test/helpers.js';
import { addDays, dayOf } from '../../../server/http.js';
import { platformJobs, platformRoutes } from '../platform.js';

const today = dayOf(new Date());
const SECRET_PLACE = 'Atlantis';

const addDaily = (day: string, status: string) =>
  testEnv.GAME.prepare(
    `INSERT INTO daily (day, status, place_id, place_name, country, subregion, is_ocean, lat, lon, radius_km, art_id, hints, created_at)
     VALUES (?1, ?2, 'gn:987654321', ?3, 'Nowhere', 'Lost', 0, 12.3456, 65.4321, 250, ?1 || ?2, '[]', 0)`,
  )
    .bind(day, status, SECRET_PLACE)
    .run();

afterEach(() => testEnv.GAME.exec('DELETE FROM daily'));

describe('GET /api/health', () => {
  it('is well only while today has a live sticker', async () => {
    const visitor = new Visitor();
    const without = await visitor.get('/api/health');
    expect(without.status).toBe(503);
    expect(without.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await without.json()).toEqual({ ok: false, version: 'development' });

    await addDaily(today, 'draft');
    await addDaily(addDays(today, 1), 'ready');
    expect((await visitor.get('/api/health')).status).toBe(503);

    await testEnv.GAME.exec('DELETE FROM daily');
    await addDaily(today, 'ready');
    const response = await visitor.get('/api/health');
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=10');
    expect(await response.json()).toEqual({ ok: true, version: 'development' });
  });

  it('is unwell, not broken, when the database does not answer', async () => {
    const handler = platformRoutes.find((route) => route.path === '/api/health')!.handler;
    const broken = { prepare: () => { throw new Error('down'); } } as unknown as D1Database;
    const ctx = testCtx();
    const response = await handler(new Request('https://idig.test/api/health'), { ...ctx, env: { ...ctx.env, GAME: broken } });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false });
  });
});

describe('GET /api/admin/health', () => {
  const ask = (token?: string) =>
    new Visitor().send('GET', '/api/admin/health', undefined, token ? { Authorization: `Bearer ${token}` } : {});

  beforeEach(async () => {
    await addDaily(today, 'ready');
    await addDaily(addDays(today, 1), 'ready');
    await addDaily(addDays(today, 2), 'draft');
  });

  it('is only for the holder of the token', async () => {
    expect((await ask()).status).toBe(401);
    expect(await (await ask('wrong')).json()).toMatchObject({ error: 'not_admin' });
  });

  it('shows how everything is doing, and never where the sticker is', async () => {
    await testEnv.CONTENT.prepare('INSERT INTO ai_spend (day, spent_microusd) VALUES (?1, 250000)').bind(today).run();
    const response = await ask('test-admin-token');
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      environment: 'development',
      databases: { content: { ok: true }, game: { ok: true } },
      daily: { live: true, readyAhead: 1 },
      warnings: ['Stickers are ready for only 1 of the coming days. Below 3 is too few.'],
      wikimedia: { today: { day: today }, inFlight: 0, pausedUntil: null },
      model: { keySet: false },
      spending: { spent: 0.25, reserved: 0, cap: 1 },
      jobs: [],
      errors: expect.any(Array),
    });
    for (const secret of [SECRET_PLACE, 'Nowhere', '987654321', '12.3456', '65.4321', 'test-admin-token']) expect(text).not.toContain(secret);
  });

  it('warns while fewer than three of the coming days are ready, and when today has none', async () => {
    const warnings = async () => (await (await ask('test-admin-token')).json<{ warnings: string[] }>()).warnings;
    await addDaily(addDays(today, 3), 'ready');
    expect(await warnings()).toHaveLength(1);
    await addDaily(addDays(today, 4), 'ready');
    expect(await warnings()).toEqual([]);
    await testEnv.GAME.prepare('DELETE FROM daily WHERE day = ?1').bind(today).run();
    expect(await warnings()).toEqual(['There is no sticker today.']);
  });
});

it('forgets error counts after a month', async () => {
  const ctx = testCtx('2026-12-24T00:20:00Z');
  const add = (day: string) =>
    ctx.env.CONTENT.prepare("INSERT INTO error_counts VALUES (?1, '/api/x', 'crash', 3)").bind(day).run();
  await add('2026-11-23');
  await add('2026-11-24');
  for (let run = 0; run < 2; run++) await platformJobs[0].run(ctx);
  const { results } = await ctx.env.CONTENT.prepare("SELECT day FROM error_counts WHERE route = '/api/x'").all();
  expect(results).toEqual([{ day: '2026-11-24' }]);
});
