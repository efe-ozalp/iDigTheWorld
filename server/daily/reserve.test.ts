import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hint } from '../../shared/contracts.js';
import { testCtx, testEnv } from '../../test/helpers.js';
import { addDays } from '../http.js';
import type { Candidate, HintModule } from '../modules.js';
import { places } from '../places.js';
import { skip } from './admin.js';
import { plainHints } from './plainHints.js';
import { readyPick } from './picks.js';
import { checkTomorrow, fillReserve, type Suppliers } from './reserve.js';

const db = testEnv.GAME;
const TODAY = '2026-12-24';
const ctx = testCtx(`${TODAY}T12:00:00Z`);

const HINTS = ['One about the region.', 'Two about its culture.', 'Three nearly tells.', 'Four about where to start.'].map((text, i) => ({
  level: i + 1,
  kind: ['region', 'culture', 'giveaway', 'antipode'][i],
  text,
})) as [Hint, Hint, Hint, Hint];

const make = (i: number, over: Partial<Candidate> = {}): Candidate => ({
  placeId: `gn:${1000 + i}`,
  name: `Qx${String.fromCharCode(97 + (i % 26))}town${i}`,
  country: 'Farland',
  continent: 'EU',
  subregion: `Region ${i % 12}`,
  isOcean: false,
  quality: 80,
  lat: (i * 7) % 60,
  lon: (i * 13) % 170,
  ...over,
});
const pool = Array.from({ length: 40 }, (_, i) => make(i));

/** Fixed places and hints, with the clock still the test's own. */
function suppliers(list: Candidate[] = pool, write: HintModule['write'] = async () => HINTS): Suppliers & { sources: string[] } {
  const sources: string[] = [];
  return {
    sources,
    candidates: { list: async () => list },
    hints: { write },
    places: {
      ...places,
      byId: async (id) => {
        const found = list.find((one) => one.placeId === id);
        return found ? { ...found, summary: 'A town.', photoUrl: '', photoCredit: '' } : null;
      },
      sources: async (id) => {
        sources.push(id);
        return [];
      },
    },
  };
}

const rows = async () =>
  (await db.prepare('SELECT day, status, place_id, subregion, art_id, why FROM daily ORDER BY day').all<Record<string, string>>()).results;
const artKeys = async () => (await testEnv.ART.list({ prefix: 'stickers/' })).objects.map((object) => object.key).sort();

/** Everything written to the log during a test. */
let printed: string[] = [];

beforeEach(async () => {
  await db.batch(['daily', 'daily_skips', 'daily_players', 'digs'].map((table) => db.prepare(`DELETE FROM ${table}`)));
  for (const key of await artKeys()) await testEnv.ART.delete(key);
  printed = [];
  for (const level of ['info', 'warn', 'error', 'log'] as const) {
    vi.spyOn(console, level).mockImplementation((...words) => void printed.push(level, ...words.map(String)));
  }
});
afterEach(() => vi.restoreAllMocks());

describe('filling the reserve', () => {
  it('fills today and the next seven days, once', async () => {
    const from = suppliers();
    await fillReserve(ctx, from);
    const first = await rows();
    expect(first.map((row) => row.day)).toEqual(Array.from({ length: 8 }, (_, i) => addDays(TODAY, i)));
    expect(new Set(first.map((row) => row.status))).toEqual(new Set(['ready']));
    expect(new Set(first.map((row) => row.place_id)).size).toBe(8);
    expect(new Set(first.map((row) => row.subregion)).size).toBe(8);
    expect(await artKeys()).toEqual(first.map((row) => `stickers/${row.art_id}.svg`).sort());
    for (const row of first) expect(row.art_id).toMatch(/^[\w-]{22}$/);

    await fillReserve(ctx, from);
    expect(await rows()).toEqual(first);
  });

  it('is safe when several copies run at once', async () => {
    const calls: string[] = [];
    const slow = suppliers(pool, async (place) => {
      calls.push(place.placeId!);
      await new Promise((resolve) => setTimeout(resolve, 5 + Math.random() * 20));
      return HINTS;
    });
    await Promise.all([fillReserve(ctx, slow), fillReserve(ctx, slow), fillReserve(ctx, slow)]);
    // One more run picks up any day a copy left to another.
    await fillReserve(ctx, slow);
    const all = await rows();
    expect(all).toHaveLength(8);
    expect(all.every((row) => row.status === 'ready')).toBe(true);
    expect(new Set(all.map((row) => row.place_id)).size).toBe(8);
    expect(new Set(all.map((row) => row.subregion)).size).toBe(8);
    expect(await artKeys()).toHaveLength(8);
    expect(calls).toHaveLength(8);
  });

  it('keeps every rule over a month of daily runs', async () => {
    const from = suppliers();
    for (let i = 0; i < 25; i++) await fillReserve(testCtx(`${addDays(TODAY, i)}T12:00:00Z`), from);
    const all = await rows();
    expect(all).toHaveLength(32);
    expect(new Set(all.map((row) => row.place_id)).size).toBe(32);
    all.forEach((row, i) => expect(all.slice(Math.max(0, i - 7), i).map((other) => other.subregion)).not.toContain(row.subregion));
  });

  it('takes another place when hints cannot be written, or would give the place away', async () => {
    const bad = new Set(pool.slice(0, 20).map((place) => place.placeId));
    const from = suppliers(pool, async (place) => {
      if (!bad.has(place.placeId!)) return HINTS;
      if (Number(place.placeId!.slice(3)) % 2) throw new Error(`Cannot write about ${place.name}`);
      return [HINTS[0], HINTS[1], { ...HINTS[2], text: `It is ${place.name.toUpperCase()}!` }, HINTS[3]];
    });
    // A day may give up after five bad places; the next run tries again.
    for (let i = 0; i < 6; i++) await fillReserve(ctx, from);
    const all = await rows();
    expect(all).toHaveLength(8);
    for (const row of all) if (!row.why.includes('"plain"')) expect(bad.has(row.place_id)).toBe(false);
  });

  it('never writes a place name to the log, even when everything fails', async () => {
    await fillReserve(ctx, suppliers(pool, async (place) => { throw new Error(place.name); }));
    vi.spyOn(testEnv.ART, 'put').mockRejectedValue(new Error('gn:1003 failed'));
    await fillReserve(ctx, suppliers());
    const text = printed.join('\n');
    expect(text).toContain('daily.hints_failed');
    expect(text).toContain('daily.pick_failed');
    expect(text).not.toMatch(/town|gn:|Farland/);
  });

  it('leaves the later days for the next run when no hints come, but not today', async () => {
    await fillReserve(ctx, suppliers(pool, async () => { throw new Error('model down'); }));
    const all = await rows();
    expect(all.map((row) => row.day)).toEqual([TODAY]);
    expect(JSON.parse(all[0].why)).toMatchObject({ hints: 'plain' });
  });

  it('recovers a day left half made by a job that died', async () => {
    const stuck = (age: number, day: string) =>
      db
        .prepare(
          `INSERT INTO daily (day, status, place_id, place_name, country, subregion, is_ocean, lat, lon, radius_km, art_id, hints, created_at)
           VALUES (?1, 'draft', ?1, 'x', 'x', ?1, 0, 0, 0, 250, ?1, '[]', ?2)`,
        )
        .bind(day, Date.now() - age)
        .run();
    await stuck(60 * 60_000, addDays(TODAY, 1));
    await stuck(1000, addDays(TODAY, 2));
    await fillReserve(ctx, suppliers());
    expect(await readyPick(addDays(TODAY, 1), ctx)).not.toBeNull();
    // This one may still be alive, so it is left to finish.
    expect(await readyPick(addDays(TODAY, 2), ctx)).toBeNull();
  });

  it('reads other places too, so the chosen one is not the only one that is quick to look up', async () => {
    const from = suppliers();
    await checkTomorrow(ctx, from);
    const [{ place_id: chosen }] = await rows();
    const read = new Set(from.sources);
    expect(read).toContain(chosen);
    expect(read.size).toBe(5);
  });
});

describe('the check at 23:00', () => {
  const late = testCtx(`${TODAY}T23:00:00Z`);
  const tomorrow = addDays(TODAY, 1);

  it('does nothing when tomorrow is ready', async () => {
    await fillReserve(ctx, suppliers());
    const before = await rows();
    await checkTomorrow(late, suppliers(pool, async () => { throw new Error('not needed'); }));
    expect(await rows()).toEqual(before);
    expect(printed).not.toContain('error');
  });

  it('raises an alert and falls back to plain hints when the writer is down', async () => {
    await checkTomorrow(late, suppliers(pool, async () => { throw new Error('model down'); }));
    const pick = await readyPick(tomorrow, late);
    expect(pick!.hints.map((hint) => [hint.level, hint.kind])).toEqual([[1, 'region'], [2, 'culture'], [3, 'giveaway'], [4, 'antipode']]);
    expect(pick!.hints.map((hint) => hint.text).join(' ')).not.toContain(pick!.place);
    expect(printed.join('\n')).toContain('daily.tomorrow_missing');
  });

  it('fails loudly when there is nothing to pick from', async () => {
    await expect(checkTomorrow(late, suppliers([]))).rejects.toThrow('Tomorrow has no sticker');
  });
});

describe('plain hints', () => {
  it('say where without saying what', async () => {
    const texts = (await plainHints(make(3, { name: 'Bogotá', continent: 'SA', lat: 4.6, lon: -74.1 }), places, ctx)).map((hint) => hint.text);
    expect(texts).toEqual([
      'Look in South America, north of the Equator and in the tropics.',
      'When the sun stands at noon over Greenwich, a sundial there would say about 7 in the morning.',
      'The name on the sticker begins with “B” and has 6 letters.',
      'To come up there, set your explorer down in the Indian Ocean, in the tropics.',
    ]);
  });
});

describe('skipping a pick', () => {
  const tomorrow = addDays(TODAY, 1);

  it('swaps the place and its art, and does not offer it again', async () => {
    const from = suppliers();
    await fillReserve(ctx, from);
    const old = (await readyPick(tomorrow, ctx))!;
    const next = await skip({ day: tomorrow, reason: 'In the news' }, ctx, from);
    expect(next).toMatchObject({ day: tomorrow, state: 'upcoming' });
    expect(next.placeId).not.toBe(old.placeId);
    expect(next.art.svg).toContain('<svg');
    expect(await artKeys()).toHaveLength(8);
    expect(await testEnv.ART.get(`stickers/${old.artId}.svg`)).toBeNull();
    expect((await db.prepare('SELECT place_id, reason FROM daily_skips').all()).results).toEqual([{ place_id: old.placeId, reason: 'In the news' }]);

    await db.prepare('DELETE FROM daily').run();
    await fillReserve(ctx, from);
    expect((await rows()).map((row) => row.place_id)).not.toContain(old.placeId);
  });

  it('refuses a day that has begun, unless forced, and keeps what players have', async () => {
    const from = suppliers();
    await fillReserve(ctx, from);
    const old = (await readyPick(TODAY, ctx))!;
    await expect(skip({ day: TODAY, reason: 'x' }, ctx, from)).rejects.toMatchObject({ status: 409 });
    const next = await skip({ day: TODAY, reason: 'x', force: true }, ctx, from);
    expect(next).toMatchObject({ state: 'live' });
    expect(next.placeId).not.toBe(old.placeId);
    // Somebody may already have the old sticker, so its picture stays.
    expect(await testEnv.ART.get(`stickers/${old.artId}.svg`)).not.toBeNull();
    await expect(skip({ day: addDays(TODAY, -1), reason: 'x', force: true }, ctx, from)).rejects.toMatchObject({ status: 409 });
  });

  it('leaves the pick alone when nothing can replace it', async () => {
    await fillReserve(ctx, suppliers());
    const old = await readyPick(tomorrow, ctx);
    const down = suppliers(pool, async () => { throw new Error('model down'); });
    await expect(skip({ day: tomorrow, reason: 'x' }, ctx, down)).rejects.toMatchObject({ status: 503 });
    expect(await readyPick(tomorrow, ctx)).toEqual(old);
  });

  it.each([{}, { day: tomorrow }, { day: '2026-13-01', reason: 'x' }, { day: 5, reason: 'x' }, { day: tomorrow, reason: ' ' }, { day: tomorrow, reason: 'x', force: 'yes' }])(
    'refuses %j',
    async (body) => {
      await expect(skip(body, ctx, suppliers())).rejects.toMatchObject({ status: 400 });
    },
  );
});
