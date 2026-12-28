import { describe, expect, it } from 'vitest';
import { testCtx } from '../test/helpers.js';
import { limits } from './limits.js';
import { places } from './places.js';
import { players } from './players.js';

const withCookie = (cookie?: string) => new Request('https://idig.test/', { headers: cookie ? { Cookie: cookie } : {} });

describe('players', () => {
  it('gives a device one lasting, hashed identity', async () => {
    const ctx = testCtx();
    expect(await players.current(withCookie(), ctx)).toBeNull();
    const first = await players.ensure(withCookie(), ctx);
    expect(first.setCookie).toMatch(/^idig_player=[\w-]{43}; HttpOnly; Secure; SameSite=Lax; Path=\/; Max-Age=34560000$/);

    const cookie = first.setCookie!.split(';')[0];
    const again = await players.ensure(withCookie(`other=1; ${cookie}`), ctx);
    expect(again).toEqual({ playerId: first.playerId });
    expect(await players.current(withCookie('idig_player=' + 'A'.repeat(43)), ctx)).toBeNull();

    const stored = await ctx.env.GAME.prepare('SELECT hex(token_hash) AS hash FROM devices').all<{ hash: string }>();
    expect(JSON.stringify(stored.results)).not.toContain(cookie.split('=')[1]);
  });

  it('stamps a visa for the country, never the town, and one for each sea', async () => {
    const ctx = testCtx();
    const { playerId } = await players.ensure(withCookie(), ctx);
    const stamped = async (lat: number, lon: number) => (await players.addStamp(playerId, (await places.at({ lat, lon }, ctx)).place, '2026-12-24', ctx, { lat, lon })).stamp;
    expect(await stamped(40.4, -3.7)).toEqual({ id: 'country:Spain', name: 'Spain', isOcean: false, firstVisit: '2026-12-24', visits: 1 });
    // Another town in the same country is the same visa.
    expect(await stamped(41.39, 2.17)).toMatchObject({ id: 'country:Spain', visits: 2 });
    expect(await stamped(-30, 80)).toMatchObject({ id: 'sea:indian-ocean', name: 'Indian Ocean', isOcean: true, visits: 1 });
    // Land that more than one country claims goes by the name of the area.
    expect(await stamped(33, 35.75)).toMatchObject({ id: 'land:golan-heights', name: 'Golan Heights', visits: 1 });
  });

  it('counts visits on one stamp per country, and keeps one sticker per day', async () => {
    const ctx = testCtx('2026-12-24T10:00:00Z');
    const { playerId } = await players.ensure(withCookie(), ctx);
    const { place } = await places.at({ lat: 40.4, lon: -3.7 }, ctx);
    expect(await players.addStamp(playerId, place, '2026-12-24', ctx)).toMatchObject({ isNew: true, stamp: { visits: 1 } });
    expect(await players.addStamp(playerId, place, '2026-12-25', ctx)).toMatchObject({
      isNew: false,
      stamp: { visits: 2, firstVisit: '2026-12-24' },
    });
    const found = { day: '2026-12-24', place: 'Madrid', image: '/api/stickers/a.svg', foundAt: ctx.now() };
    const sticker = await players.addDailySticker(playerId, found, ctx);
    expect(sticker).toMatchObject({ id: 'daily:2026-12-24', kind: 'daily', foundAt: '2026-12-24T10:00:00.000Z' });
    expect(await players.addDailySticker(playerId, { ...found, image: '/other.svg' }, ctx)).toEqual(sticker);
  });
});

describe('limits', () => {
  it('stops at the limit and starts again in the next window', async () => {
    const take = (now: string) => limits.take('test', 'someone', 2, 60, testCtx(now));
    expect(await take('2026-12-24T10:00:01Z')).toBe(true);
    expect(await take('2026-12-24T10:00:02Z')).toBe(true);
    expect(await take('2026-12-24T10:00:03Z')).toBe(false);
    expect(await take('2026-12-24T10:01:00Z')).toBe(true);
  });

  it('never keeps a raw address, and changes the hash daily', async () => {
    const from = (ip: string, now: string) =>
      limits.network(new Request('https://idig.test/', { headers: { 'CF-Connecting-IP': ip } }), testCtx(now));
    const today = await from('203.0.113.7', '2026-12-24T10:00:00Z');
    expect(today).toMatch(/^[0-9a-f]{24}$/);
    expect(await from('203.0.113.7', '2026-12-24T23:00:00Z')).toBe(today);
    expect(await from('203.0.113.7', '2026-12-25T10:00:00Z')).not.toBe(today);
    expect(await from('2001:db8:1:2:aaaa::1', '2026-12-24T10:00:00Z')).toBe(
      await from('2001:db8:1:2:bbbb::9', '2026-12-24T10:00:00Z'),
    );
  });
});
