import { afterEach, describe, expect, it } from 'vitest';
import { players } from '../../../server/players.js';
import type { LinkResponse, PassportResponse, Stamp } from '../../../shared/contracts.js';
import type { Place } from '../../../shared/types.js';
import { testCtx, testEnv, Visitor } from '../../../test/helpers.js';
import { joinDevice, MOVED_TABLES } from './join.js';

const db = testEnv.GAME;
const all = async <T>(sql: string, ...values: unknown[]) => (await db.prepare(sql).bind(...values).all<T>()).results;

/** Every table that says something about a player, read from the database, so that later ones are covered too. */
const tablesAboutPlayers = async () =>
  (
    await all<{ name: string }>(
      `SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c
        WHERE m.type = 'table' AND c.name = 'player_id' ORDER BY m.name`,
    )
  ).map((table) => table.name);

/** One row for a player in any table at all, with something plausible in each column that needs a value. */
async function fillIn(table: string, playerId: number) {
  const columns = await all<{ name: string; type: string; notnull: number; dflt_value: unknown; pk: number }>(
    'SELECT * FROM pragma_table_info(?1)',
    table,
  );
  const needed = columns.filter((column) => column.name === 'player_id' || ((column.notnull || column.pk) && column.dflt_value === null));
  const values = needed.map((column) => {
    if (column.name === 'player_id') return playerId;
    if (column.type === 'BLOB') return crypto.getRandomValues(new Uint8Array(32));
    return column.type === 'TEXT' ? crypto.randomUUID() : 1;
  });
  await db
    .prepare(`INSERT INTO ${table} (${needed.map((c) => c.name).join(', ')}) VALUES (${values.map(() => '?').join(', ')})`)
    .bind(...values)
    .run();
}
const rowsOf = async (table: string, playerId: number) =>
  (await all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE player_id = ?1`, playerId))[0].n;

const place = (id: string, name = id): Place => ({
  placeId: id, name, country: 'Testland', isOcean: false, lat: 0, lon: 0, summary: '', photoUrl: '', photoCredit: '',
});
const idOf = async (visitor: Visitor) =>
  (await players.current(new Request('https://idig.test/', { headers: { Cookie: visitor.cookie! } }), testCtx()))!.playerId;

/** A visitor with Madison's sticker, and so a passport. */
async function newcomer() {
  const visitor = new Visitor();
  await visitor.post('/api/passport/collectibles', { id: 'madison' });
  return { visitor, id: await idOf(visitor) };
}
const keyOf = async (visitor: Visitor) => ((await (await visitor.post('/api/player/key')).json()) as { key: string }).key;
const read = async (visitor: Visitor) => (await (await visitor.get('/api/passport')).json()) as PassportResponse;
/** Joining from a network of its own, so that tests never use up each other's tries. */
let network = 0;
const join = (visitor: Visitor, key: string) =>
  visitor.send('POST', '/api/player/link', { key }, { 'CF-Connecting-IP': `198.51.100.${++network}` });

afterEach(() => db.prepare('DROP TRIGGER IF EXISTS power_cut').run());

describe('joining two passports', () => {
  it('has a plan for every table that mentions a player', async () => {
    expect((await tablesAboutPlayers()).filter((table) => table !== 'players' && table !== 'passport_keys')).toEqual([...MOVED_TABLES].sort());
  });

  it('combines stickers and stamps: earliest date, visits added, the owner’s positions kept', async () => {
    const [owner, joiner] = [await newcomer(), await newcomer()];
    const ctx = testCtx('2026-12-20T10:00:00Z');
    const daily = (day: string) => ({ day, place: 'Nairobi', image: `/${day}.svg`, foundAt: new Date(`${day}T09:00:00Z`) });
    await players.addDailySticker(owner.id, daily('2026-12-18'), ctx);
    await players.addDailySticker(joiner.id, daily('2026-12-19'), ctx);
    await owner.visitor.send('PATCH', '/api/passport/stickers/madison', { x: 0.3, y: 0.3 });
    await db.prepare(`UPDATE stickers SET found_at = 5000 WHERE player_id = ?1 AND sticker_id = 'madison'`).bind(joiner.id).run();
    for (const [id, placeId, day] of [
      [owner.id, 'gn:1', '2026-12-10'], [owner.id, 'gn:2', '2026-12-11'],
      [joiner.id, 'gn:2', '2026-12-05'], [joiner.id, 'gn:2', '2026-12-06'], [joiner.id, 'gn:3', '2026-12-07'],
    ] as const) await players.addStamp(id, place(placeId), day, ctx);
    await db.batch([
      db.prepare(`UPDATE players SET digs = 4, created_day = '2026-12-10' WHERE player_id = ?1`).bind(owner.id),
      db.prepare(`UPDATE players SET digs = 3, created_day = '2026-12-05' WHERE player_id = ?1`).bind(joiner.id),
    ]);

    const response = await join(joiner.visitor, await keyOf(owner.visitor));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      player: { since: '2026-12-05', hasKey: true, digs: 7 },
      added: { stickers: 1, stamps: 1 },
    } satisfies LinkResponse);

    const passport = await read(joiner.visitor);
    expect(passport).toEqual(await read(owner.visitor));
    expect(passport.stickers.map((s) => s.id).sort()).toEqual(['daily:2026-12-18', 'daily:2026-12-19', 'madison']);
    expect(passport.stickers.find((s) => s.id === 'madison')).toMatchObject({ x: 0.3, y: 0.3, foundAt: '1970-01-01T00:00:05.000Z' });
    expect(passport.stamps.map((s: Stamp) => [s.placeId, s.firstVisit, s.visits])).toEqual([
      ['gn:1', '2026-12-10', 1], ['gn:3', '2026-12-07', 1], ['gn:2', '2026-12-05', 3],
    ]);
    for (const table of await tablesAboutPlayers()) expect(await rowsOf(table, joiner.id), table).toBe(0);
  });

  it('changes nothing when a device uses its own key, or the same key twice', async () => {
    const [owner, joiner] = [await newcomer(), await newcomer()];
    await players.addStamp(joiner.id, place('gn:9'), '2026-12-07', testCtx());
    const key = await keyOf(owner.visitor);
    const before = await read(owner.visitor);
    expect(await (await join(owner.visitor, key)).json()).toEqual({ player: before.player, added: { stickers: 0, stamps: 0 } });
    expect(await read(owner.visitor)).toEqual(before);

    await join(joiner.visitor, key);
    const joined = await read(owner.visitor);
    expect(joined.stampCount).toBe(1);
    expect(await (await join(joiner.visitor, key)).json()).toMatchObject({ added: { stickers: 0, stamps: 0 } });
    expect(await read(owner.visitor)).toEqual(joined);
  });

  it('survives two joins sent at the same moment', async () => {
    const [owner, joiner] = [await newcomer(), await newcomer()];
    await players.addStamp(joiner.id, place('gn:9'), '2026-12-07', testCtx());
    const key = await keyOf(owner.visitor);
    const twice = await Promise.all([join(joiner.visitor, key), join(joiner.visitor, key)]);
    expect(twice.map((response) => response.status)).toEqual([200, 200]);
    expect((await read(joiner.visitor)).stamps).toMatchObject([{ placeId: 'gn:9', visits: 1 }]);
  });

  it('brings along every device of the passport that joins, and stops its key working', async () => {
    const [owner, joiner] = [await newcomer(), await newcomer()];
    const tablet = new Visitor();
    const oldKey = await keyOf(joiner.visitor);
    expect((await join(tablet, oldKey)).status).toBe(200);
    expect(tablet.cookie).toMatch(/^idig_player=[\w-]{43}$/);

    await join(joiner.visitor, await keyOf(owner.visitor));
    expect(await read(tablet)).toEqual(await read(owner.visitor));
    expect((await join(new Visitor(), oldKey)).status).toBe(404);
  });

  it('keeps a sticker that was found but not yet peeled, and never undoes a claim', async () => {
    const [owner, joiner] = [await newcomer(), await newcomer()];
    const record = (day: string, id: number, hints: number, dig: string | null, claimed: number | null) =>
      db.prepare('INSERT INTO daily_players (day, player_id, hints, found_dig, found_at, claimed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
        .bind(day, id, hints, dig, dig && 100, claimed);
    await db.batch([
      record('d1', owner.id, 1, null, null), record('d1', joiner.id, 2, 'joiner-dig', null),
      record('d2', owner.id, 0, 'owner-dig', null), record('d2', joiner.id, 0, 'joiner-dig', 200),
      record('d3', owner.id, 0, 'owner-dig', 300), record('d3', joiner.id, 0, 'joiner-dig', null),
      record('d4', joiner.id, 0, 'joiner-dig', null),
      db.prepare(`INSERT INTO digs (dig_id, player_id, day, started_at, lat, lon) VALUES ('joiner-dig', ?1, 'd1', 1, 0, 0)`).bind(joiner.id),
    ]);
    await join(joiner.visitor, await keyOf(owner.visitor));
    expect(await all('SELECT day, hints, found_dig, claimed_at FROM daily_players WHERE player_id = ?1 ORDER BY day', owner.id)).toEqual([
      { day: 'd1', hints: 3, found_dig: 'joiner-dig', claimed_at: null },
      { day: 'd2', hints: 0, found_dig: 'joiner-dig', claimed_at: 200 },
      { day: 'd3', hints: 0, found_dig: 'owner-dig', claimed_at: 300 },
      { day: 'd4', hints: 0, found_dig: 'joiner-dig', claimed_at: null },
    ]);
    expect(await rowsOf('digs', owner.id)).toBe(1);
  });

  it('ends in one passport with everything when two devices use each other’s keys at once', async () => {
    const [a, b] = [await newcomer(), await newcomer()];
    await players.addStamp(a.id, place('gn:7'), '2026-12-07', testCtx());
    await players.addStamp(b.id, place('gn:8'), '2026-12-08', testCtx());
    const [keyA, keyB] = [await keyOf(a.visitor), await keyOf(b.visitor)];
    const answers = await Promise.all([join(a.visitor, keyB), join(b.visitor, keyA)]);
    for (const { status } of answers) expect([200, 404]).toContain(status);
    expect(answers.some((answer) => answer.status === 200)).toBe(true);
    const passport = await read(a.visitor);
    expect(passport).toEqual(await read(b.visitor));
    expect(passport.stamps.map((s) => s.placeId)).toEqual(['gn:8', 'gn:7']);
  });

  it('leaves a device’s passport alone when the other one has just been deleted', async () => {
    const { visitor, id } = await newcomer();
    const before = await read(visitor);
    const gone = 2 ** 52 + 1;
    await expect(joinDevice({ playerId: id }, gone, testCtx())).rejects.toMatchObject({ status: 404 });
    await expect(joinDevice({ hash: new Uint8Array(32), day: '2026-12-24' }, gone, testCtx())).rejects.toMatchObject({ status: 404 });
    expect(await read(visitor)).toEqual(before);
  });

  it('loses nothing when it fails at the very last step, and works when tried again', async () => {
    const [owner, joiner] = [await newcomer(), await newcomer()];
    await players.addStamp(joiner.id, place('gn:9'), '2026-12-07', testCtx());
    const key = await keyOf(owner.visitor);
    const before = [await read(owner.visitor), await read(joiner.visitor)];
    await db.prepare(`CREATE TRIGGER power_cut BEFORE DELETE ON players BEGIN SELECT RAISE(ABORT, 'power cut'); END`).run();
    expect((await join(joiner.visitor, key)).status).toBe(500);
    expect([await read(owner.visitor), await read(joiner.visitor)]).toEqual(before);

    await db.prepare('DROP TRIGGER power_cut').run();
    expect((await join(joiner.visitor, key)).status).toBe(200);
    expect((await read(owner.visitor)).stampCount).toBe(1);
  });
});

describe('deleting a passport', () => {
  it('finds the player’s rows in every table by an index, however big the table is', async () => {
    for (const table of [...(await tablesAboutPlayers()), 'players']) {
      const plan = await all<{ detail: string }>(`EXPLAIN QUERY PLAN DELETE FROM ${table} WHERE player_id = 1`);
      expect(plan[0].detail, table).toMatch(/^SEARCH/);
      for (const step of plan) expect(step.detail, table).not.toMatch(/^SCAN/);
    }
  });

  it('removes every row about the player from every table, on every device, and nobody else’s', async () => {
    const [player, neighbour] = [await newcomer(), await newcomer()];
    const tablet = new Visitor();
    await join(tablet, await keyOf(player.visitor));
    const tables = await tablesAboutPlayers();
    expect(tables).toEqual(expect.arrayContaining(['card_reports', 'daily_players', 'devices', 'digs', 'passport_keys', 'stamps', 'stickers']));
    for (const { id } of [player, neighbour]) {
      for (const table of tables) if ((await rowsOf(table, id)) === 0) await fillIn(table, id);
      await db.prepare(`INSERT INTO counters VALUES ('digs:' || ?1 || ':1', 1, 1)`).bind(String(id)).run();
    }

    const response = await tablet.send('DELETE', '/api/player', { confirm: true });
    expect(response.status).toBe(204);
    expect(response.headers.get('Set-Cookie')).toBe('idig_player=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
    for (const table of tables) {
      expect(await rowsOf(table, player.id), table).toBe(0);
      expect(await rowsOf(table, neighbour.id), table).toBeGreaterThan(0);
    }
    const counters = (await all<{ key: string }>('SELECT key FROM counters')).map((row) => row.key).join();
    expect(counters).not.toContain(String(player.id));
    expect(counters).toContain(String(neighbour.id));

    // The other device finds no passport, and asking again is fine.
    expect(await (await player.visitor.get('/api/player')).json()).toEqual({ player: null });
    expect((await player.visitor.get('/api/passport')).status).toBe(401);
    expect((await player.visitor.send('DELETE', '/api/player', { confirm: true })).status).toBe(204);
  });

  it('asks for confirmation', async () => {
    const { visitor } = await newcomer();
    for (const body of [{}, { confirm: 'true' }, { confirm: false }]) {
      expect((await visitor.send('DELETE', '/api/player', body)).status).toBe(400);
    }
    expect((await read(visitor)).stickers).toHaveLength(1);
  });
});
