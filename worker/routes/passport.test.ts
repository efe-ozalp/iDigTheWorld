import { describe, expect, it } from 'vitest';
import { players } from '../../server/players.js';
import type { PassportResponse, PlayerExport } from '../../shared/contracts.js';
import { PASSPORT_WORDS } from '../../shared/passportWords.js';
import type { Place } from '../../shared/types.js';
import { testCtx, testEnv, Visitor } from '../../test/helpers.js';
import { cleanUp } from './passport/cleanup.js';
import { newKey } from './passport/key.js';

const db = testEnv.GAME;
const count = async (table: string) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
const body = async <T = Record<string, unknown>>(response: Response) => (await response.json()) as T;
const madison = (x = 0.4, y = 0.5, tilt = 3) => ({ version: 1, stickers: [{ id: 'madison', x, y, tilt }] });
const place = (placeId: string, name: string, isOcean = false): Place => ({
  placeId, name, country: isOcean ? '' : 'Testland', isOcean, lat: 0, lon: 0, summary: '', photoUrl: '', photoCredit: '',
});
const requestFrom = (visitor: Visitor) => new Request('https://idig.test/', { headers: { Cookie: visitor.cookie! } });
const idOf = async (visitor: Visitor) => (await players.current(requestFrom(visitor), testCtx()))!.playerId;
async function newcomer() {
  const visitor = new Visitor();
  await visitor.post('/api/passport/import', madison());
  return visitor;
}

describe('a player', () => {
  it('is never made by just opening the page', async () => {
    const before = await count('players');
    const visitor = new Visitor();
    const response = await visitor.get('/api/player');
    expect(await body(response)).toEqual({ player: null });
    expect(response.headers.get('Set-Cookie')).toBeNull();
    for (const path of ['/api/passport', '/api/player/export']) {
      const refused = await visitor.get(path);
      expect(refused.status).toBe(401);
      expect(await body(refused)).toMatchObject({ error: 'no_player' });
    }
    expect((await visitor.post('/api/player/key')).status).toBe(401);
    expect((await visitor.send('PATCH', '/api/passport/stickers/madison', { x: 0, y: 0 })).status).toBe(401);
    expect(await count('players')).toBe(before);
  });

  it('is whole even when two first requests race', async () => {
    const answers = await Promise.all([0, 1].map(() => new Visitor().post('/api/passport/import', madison())));
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    const broken = await db
      .prepare('SELECT COUNT(*) AS n FROM players WHERE player_id NOT IN (SELECT player_id FROM devices)')
      .first<{ n: number }>();
    expect(broken!.n).toBe(0);
  });

  it('is not left half made when the device cannot be stored', async () => {
    const before = await count('players');
    await db.prepare(`CREATE TRIGGER no_devices BEFORE INSERT ON devices BEGIN SELECT RAISE(ABORT, 'full'); END`).run();
    expect((await new Visitor().post('/api/passport/import', madison())).status).toBe(500);
    await db.prepare('DROP TRIGGER no_devices').run();
    expect(await count('players')).toBe(before);
  });

  it('is noted as seen once a day, and gets a fresh cookie then', async () => {
    const visitor = new Visitor();
    const first = await players.ensure(new Request('https://idig.test/'), testCtx('2026-12-24T10:00:00Z'));
    visitor.cookie = first.setCookie!.split(';')[0];
    const seen = () => db.prepare('SELECT seen_day FROM players WHERE player_id = ?1').bind(first.playerId).first('seen_day');
    const ensure = (now: string) => players.ensure(requestFrom(visitor), testCtx(now));

    expect((await ensure('2026-12-24T23:00:00Z')).setCookie).toBeUndefined();
    expect((await ensure('2026-12-26T09:00:00Z')).setCookie).toBe(first.setCookie);
    expect(await seen()).toBe('2026-12-26');

    // Nothing more is written that day.
    await db.prepare(`CREATE TRIGGER read_only BEFORE UPDATE ON players BEGIN SELECT RAISE(ABORT, 'written'); END`).run();
    expect(await ensure('2026-12-26T10:00:00Z')).toEqual({ playerId: first.playerId });
    await db.prepare('DROP TRIGGER read_only').run();
  });

  it('keeps nothing readable about a token or key in the database', async () => {
    const visitor = await newcomer();
    const { key } = await body<{ key: string }>(await visitor.post('/api/player/key'));
    const stored = await db.batch([
      db.prepare('SELECT CAST(token_hash AS TEXT) AS a, hex(token_hash) AS b FROM devices'),
      db.prepare('SELECT CAST(key_hash AS TEXT) AS a, hex(key_hash) AS b FROM passport_keys'),
      db.prepare('SELECT * FROM counters'),
    ]);
    const text = JSON.stringify(stored.map((answer) => answer.results));
    expect(text).not.toContain(visitor.cookie!.split('=')[1]);
    for (const word of key.split(' ')) expect(text).not.toContain(word);
    expect(text).not.toContain('203.0.113');
  });

  it('can only be made so many times from one network', async () => {
    const from = () => new Visitor().send('POST', '/api/passport/import', madison(), { 'CF-Connecting-IP': '192.0.2.50' });
    expect((await from()).status).toBe(200);
    await db.prepare(`UPDATE counters SET count = 1000 WHERE key LIKE 'new-players:%'`).run();
    const refused = await from();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    await db.prepare(`DELETE FROM counters WHERE key LIKE 'new-players:%'`).run();
  });
});

describe('importing an old passport', () => {
  it('takes only stickers we know, and looks their picture and name up itself', async () => {
    const visitor = new Visitor();
    const response = await visitor.post('/api/passport/import', {
      version: 1,
      stickers: [
        { id: 'madison', x: 9, y: -9, tilt: 720, image: 'https://evil.test/x.png', place: '<b>Evil</b>' },
        { id: 'daily:2026-12-24', x: 0.5, y: 0.5, tilt: 0 },
        { id: 'constructor', x: 0.5, y: 0.5, tilt: 0 },
      ],
      extra: 'ignored',
    });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const passport = await body<PassportResponse>(response);
    expect(passport).toMatchObject({ player: { hasKey: false, digs: 0 }, stamps: [], stampCount: 0, nextStamps: null });
    expect(passport.stickers).toEqual([
      { id: 'madison', kind: 'collectible', place: 'Madison', image: '/stickers/madison.png', x: 0.9, y: 0.16, tilt: 30, foundAt: expect.any(String) },
    ]);
  });

  it('changes nothing the second time', async () => {
    const visitor = new Visitor();
    const first = await body(await visitor.post('/api/passport/import', madison(0.3)));
    expect(await body(await visitor.post('/api/passport/import', madison(0.8)))).toEqual(first);
  });

  it('refuses anything of the wrong shape', async () => {
    const sticker = { id: 'madison', x: 0.5, y: 0.5, tilt: 0 };
    const before = await count('players');
    for (const bad of [
      {}, { version: 2, stickers: [] }, { version: 1 }, { version: 1, stickers: {} }, { version: 1, stickers: [null] },
      { version: 1, stickers: [{ ...sticker, id: 7 }] }, { version: 1, stickers: [{ ...sticker, x: '0.5' }] },
      { version: 1, stickers: [{ ...sticker, tilt: null }] }, { version: 1, stickers: Array(101).fill(sticker) },
    ]) expect((await new Visitor().post('/api/passport/import', bad)).status, JSON.stringify(bad)).toBe(400);
    const huge = new Request('https://idig.test/api/passport/import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"version":1,"stickers":[{"id":"madison","x":1e999,"y":0,"tilt":0}]}',
    });
    expect((await (await import('../index.js')).default.fetch(huge as never, testEnv, { waitUntil() {} } as never)).status).toBe(400);
    expect(await count('players')).toBe(before);
  });
});

describe('stickers', () => {
  it('collects a permanent one once, and no others', async () => {
    const visitor = new Visitor();
    const first = await body(await visitor.post('/api/passport/collectibles', { id: 'madison' }));
    expect(first).toMatchObject({ sticker: { id: 'madison', kind: 'collectible', x: 0.75, y: 0.5, tilt: -6 } });
    expect(await body(await visitor.post('/api/passport/collectibles', { id: 'madison' }))).toEqual(first);
    expect((await visitor.post('/api/passport/collectibles', { id: 'daily:2026-12-24' })).status).toBe(404);
    expect((await visitor.post('/api/passport/collectibles', {})).status).toBe(400);
  });

  it('stay where they are put, inside the page, and only in one’s own passport', async () => {
    const [visitor, other] = [await newcomer(), new Visitor()];
    await other.post('/api/passport/import', { version: 1, stickers: [] });
    const move = (who: Visitor, id: string, to: unknown) => who.send('PATCH', `/api/passport/stickers/${id}`, to);
    const moved = await move(visitor, 'madison', { x: 0.25, y: 4 });
    expect(moved.status).toBe(204);
    expect((await body<PassportResponse>(await visitor.get('/api/passport'))).stickers[0]).toMatchObject({ x: 0.25, y: 0.84, tilt: 3 });
    expect((await move(visitor, 'madison', { x: 'left', y: 0 })).status).toBe(400);
    expect((await move(visitor, 'daily:2026-12-24', { x: 0.5, y: 0.5 })).status).toBe(404);
    expect((await move(other, 'madison', { x: 0.5, y: 0.5 })).status).toBe(404);
  });
});

describe('stamps', () => {
  it('come newest first, sixty at a time, with their own names', async () => {
    const visitor = await newcomer();
    const id = await idOf(visitor);
    const ctx = testCtx();
    for (let i = 0; i < 65; i++) await players.addStamp(id, place(`gn:${i}`, `Town ${i}`), `2026-1${i % 2}-0${1 + (i % 9)}`, ctx);
    await players.addStamp(id, place('sea:coral-sea', 'Coral Sea', true), '2026-12-24', ctx);

    const first = await body<PassportResponse>(await visitor.get('/api/passport'));
    expect(first.stampCount).toBe(66);
    expect(first.stamps).toHaveLength(60);
    expect(first.stamps[0]).toEqual({ placeId: 'sea:coral-sea', name: 'Coral Sea', country: '', isOcean: true, firstVisit: '2026-12-24', visits: 1 });
    const rest = await body<PassportResponse>(await visitor.get(`/api/passport?stamps=${encodeURIComponent(first.nextStamps!)}`));
    expect(rest.stamps).toHaveLength(6);
    expect(rest.nextStamps).toBeNull();
    const every = [...first.stamps, ...rest.stamps];
    expect(new Set(every.map((stamp) => stamp.placeId)).size).toBe(66);
    expect(every.map((stamp) => stamp.firstVisit)).toEqual(every.map((stamp) => stamp.firstVisit).sort().reverse());
    expect((await visitor.get('/api/passport?stamps=nonsense')).status).toBe(400);
  });

  it('look a missing name up, and still show a stamp whose place is gone', async () => {
    const visitor = await newcomer();
    const id = await idOf(visitor);
    for (const placeId of ['gn:3117735', 'gn:404', 'sea:lost-sea']) {
      await db.prepare(`INSERT INTO stamps (player_id, place_id, first_day) VALUES (?1, ?2, '2026-12-24')`).bind(id, placeId).run();
    }
    const { stamps } = await body<PassportResponse>(await visitor.get('/api/passport'));
    expect(stamps.map((stamp) => [stamp.name, stamp.isOcean])).toEqual([
      ['Lost Sea', true], ['A place on Earth', false], ['Madrid', false],
    ]);
  });
});

describe('the passport key', () => {
  // Each test tries from its own network.
  let network = 0;
  const from = () => ({ 'CF-Connecting-IP': `198.51.100.${100 + ++network}` });
  const link = (visitor: Visitor, key: unknown, headers = from()) => visitor.send('POST', '/api/player/link', { key }, headers);

  it('is six words from the list, different every time', () => {
    const words = new Set(PASSPORT_WORDS);
    const seen = new Set<string>();
    const used = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const key = newKey();
      expect(key.split(' ')).toHaveLength(6);
      key.split(' ').forEach((word) => used.add(word));
      seen.add(key);
    }
    expect(seen.size).toBe(3000);
    // 18,000 draws miss any one word about once in 6,500 lists, so nearly all of them turn up.
    expect(used.size).toBeGreaterThan(2040);
    for (const word of used) expect(words.has(word)).toBe(true);
  });

  it('opens the passport on another device however it is typed', async () => {
    const visitor = await newcomer();
    const { key } = await body<{ key: string }>(await visitor.post('/api/player/key'));
    expect(await body(await visitor.get('/api/player'))).toMatchObject({ player: { hasKey: true } });
    for (const typed of [key.toUpperCase(), key.replace(/ /g, '-'), `  ${key.replace(/ /g, '   ')} `, key.replace(/ /g, '')]) {
      const device = new Visitor();
      const response = await link(device, typed);
      expect(response.status, typed).toBe(200);
      expect(response.headers.get('Set-Cookie')).toContain('HttpOnly; Secure; SameSite=Lax');
      expect(await body(await device.get('/api/passport'))).toEqual(await body(await visitor.get('/api/passport')));
    }
  });

  it('stops working when a new one is made', async () => {
    const visitor = await newcomer();
    const old = await body<{ key: string }>(await visitor.post('/api/player/key'));
    const fresh = await body<{ key: string }>(await visitor.post('/api/player/key'));
    expect((await link(new Visitor(), old.key)).status).toBe(404);
    expect((await link(new Visitor(), fresh.key)).status).toBe(200);
  });

  it('answers every wrong key alike, and makes nothing', async () => {
    const visitor = await newcomer();
    const { key } = await body<{ key: string }>(await visitor.post('/api/player/key'));
    const before = [await count('players'), await count('devices')];
    const answers = [];
    for (const wrong of [newKey(), 'granite', '', 'x'.repeat(5000), `${key} ${key}`, key.split(' ').slice(0, 5).join(' '), key.split(' ').reverse().join(' ')]) {
      const response = await link(new Visitor(), wrong);
      answers.push([response.status, response.headers.get('Set-Cookie'), await response.text()].join('|'));
    }
    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toMatch(/^404\|\|{"error":"not_found"/);
    for (const notText of [undefined, 7, ['a']]) expect((await link(new Visitor(), notText)).status).toBe(400);
    expect([await count('players'), await count('devices')]).toEqual(before);
  });

  it('can be wrong a hundred times an hour from one network, and right as often as a class needs', async () => {
    const visitor = await newcomer();
    const { key } = await body<{ key: string }>(await visitor.post('/api/player/key'));
    const school = from();
    const tries = async (n: number, words: () => string) =>
      (await Promise.all(Array.from({ length: n }, () => link(new Visitor(), words(), school)))).map((response) => response.status);
    expect(new Set(await tries(99, newKey))).toEqual(new Set([404]));
    expect(new Set(await tries(35, () => key))).toEqual(new Set([200]));
    // Five more at once: one of them is the hundredth, and the others are too many.
    expect((await tries(5, newKey)).sort()).toEqual([404, 429, 429, 429, 429]);
    const refused = await link(new Visitor(), key, school);
    expect(refused.status).toBe(429);
    expect(await body(refused)).toMatchObject({ error: 'rate_limited' });
    const wait = Number(refused.headers.get('Retry-After'));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(3600);
    expect((await link(new Visitor(), key)).status).toBe(200);
  });
});

describe('saving a copy', () => {
  it('holds everything, as a download', async () => {
    const visitor = await newcomer();
    const id = await idOf(visitor);
    const rows = Array.from({ length: 510 }, (_, i) =>
      db.prepare(`INSERT INTO stamps (player_id, place_id, first_day, name) VALUES (?1, ?2, '2026-12-24', 'Town')`).bind(id, `gn:${i}`));
    await db.batch(rows);
    const response = await visitor.get('/api/player/export');
    expect(response.headers.get('Content-Disposition')).toMatch(/^attachment; filename="idigtheworld-passport-\d{4}-\d\d-\d\d\.json"$/);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const copy = await body<PlayerExport>(response);
    expect(copy.stickers).toHaveLength(1);
    expect(new Set(copy.stamps.map((stamp) => stamp.placeId)).size).toBe(510);
    expect(JSON.stringify(copy)).not.toContain(String(id));
  });
});

describe('the nightly clean-up', () => {
  it('removes old digs, spent counters and abandoned passports, but never one with a sticker or a key', async () => {
    await db.batch(['players', 'counters'].map((table) => db.prepare(`DELETE FROM ${table}`)));
    const seen = (id: number, day: string) =>
      db.prepare('INSERT INTO players (player_id, created_day, seen_day) VALUES (?1, ?2, ?2)').bind(id, day);
    const dig = (id: string, day: string) =>
      db.prepare('INSERT INTO digs (dig_id, player_id, day, started_at, lat, lon) VALUES (?1, 5, ?2, 0, 0, 0)').bind(id, day);
    const now = Date.parse('2026-12-24T00:20:00Z');
    await db.batch([
      seen(1, '2025-11-23'), seen(2, '2025-11-23'), seen(3, '2025-11-23'), seen(4, '2025-11-24'), seen(5, '2026-12-23'),
      ...Array.from({ length: 7 }, (_, i) => seen(10 + i, '2025-01-01')),
      db.prepare(`INSERT INTO stickers VALUES (2, 'madison', 'Madison', '', 0, 0.5, 0.5, 0)`),
      db.prepare(`INSERT INTO passport_keys VALUES (3, x'00', '2025-11-23')`),
      db.prepare(`INSERT INTO stamps (player_id, place_id, first_day) VALUES (1, 'gn:1', '2025-11-23')`),
      dig('old', '2026-11-23'), dig('kept', '2026-11-24'),
      db.prepare(`INSERT INTO counters VALUES ('spent', 1, ?1), ('running', 1, ?2)`).bind(now, now + 1),
    ]);
    // Small batches, so that it has to go round more than once. Running it again is harmless.
    for (let i = 0; i < 2; i++) {
      await cleanUp(testCtx(new Date(now)), 2);
      const left = async (sql: string) => (await db.prepare(sql).raw()).flat();
      expect(await left('SELECT player_id FROM players ORDER BY player_id')).toEqual([2, 3, 4, 5]);
      expect(await left('SELECT dig_id FROM digs')).toEqual(['kept']);
      expect(await left('SELECT key FROM counters')).toEqual(['running']);
      expect(await count('stamps')).toBe(0);
    }
  });
});
