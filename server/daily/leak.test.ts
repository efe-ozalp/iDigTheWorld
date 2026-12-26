/// <reference types="vite/types/importMeta.d.ts" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DigResponse, SurfaceResponse } from '../../shared/contracts.js';
import { antipode, distanceKm } from '../../shared/geo.js';
import type { LatLon } from '../../shared/types.js';
import { testCtx, testEnv, Visitor as OneVisitor } from '../../test/helpers.js';
import { runScheduled } from '../../worker/jobs.js';
import { addDays } from '../http.js';
import type { Route } from '../modules.js';
import { clearGame, plant, quietWikimedia, type Planted } from './testing.js';

/**
 * The promise the whole game rests on: until a player has found the day's
 * sticker, nothing the server sends or logs says where it is. Every route the
 * Worker has is found and called here, so a route added later by anyone is
 * covered without touching this file.
 */
const modules = import.meta.glob<Record<string, unknown>>(['../../worker/routes/*.ts', '!**/*.test.ts'], { eager: true });
const ROUTES: Route[] = Object.values(modules)
  .flatMap((module) => Object.entries(module).flatMap(([name, value]) => (name.endsWith('Routes') ? (value as Route[]) : [])));

const TODAY = '2026-12-24';

/** Names and numbers that cannot turn up by chance. */
const SECRET: Partial<Planted> = {
  placeId: 'gn:907431188',
  place: 'Zzyzxholm',
  country: 'Quuxistan',
  subregion: 'Farthest Foonland',
  lat: -23.4567,
  lon: 133.8765,
};
const NEXT: Partial<Planted> = { placeId: 'gn:907431199', place: 'Wyvernquay', country: 'Blorovia', subregion: 'Nether Foonland', lat: 47.1357, lon: 88.2461 };

const at: LatLon = { lat: SECRET.lat!, lon: SECRET.lon! };
/** About 264 km north-east of the sticker: just outside its radius. */
const NEAR_MISS: LatLon = { lat: at.lat + 1.7, lon: at.lon + 1.79 };
const POINTS: LatLon[] = [NEAR_MISS, { lat: 40.4, lon: -3.7 }, { lat: -43, lon: 91 }, { lat: 35.7, lon: 139.7 }, { lat: 0, lon: 0 }];

/** Sends every request from another address, or the flood limit would answer in place of the routes. */
class Visitor extends OneVisitor {
  static requests = 0;
  override send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    Visitor.requests += 1;
    return super.send(method, path, body, { 'CF-Connecting-IP': `10.0.${Visitor.requests >> 8}.${Visitor.requests & 255}`, ...headers });
  }
}

let printed: string[] = [];
let picks: Planted[] = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T10:00:00Z`));
  printed = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
    vi.spyOn(console, level).mockImplementation((...words) => {
      printed.push(words.map((word) => (word instanceof Error ? `${word.name} ${word.message} ${word.stack}` : typeof word === 'string' ? word : JSON.stringify(word))).join(' '));
    });
  }
  quietWikimedia();
  await clearGame();
  picks = [await plant(TODAY, SECRET), await plant(addDays(TODAY, 1), NEXT)];
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Every way of writing something that gives a pick away. */
function forbidden(pick: Planted): RegExp[] {
  const number = (value: number) => new RegExp(`${String(Math.abs(value)).slice(0, 5).replace('.', '[.,]')}`);
  const words = [pick.place, pick.country, pick.subregion, pick.placeId.replace('gn:', ''), pick.artId];
  const far = antipode(pick);
  return [
    ...words.flatMap((word) => [new RegExp(word, 'i'), new RegExp(encodeURIComponent(word), 'i'), new RegExp(btoa(word).slice(0, 10))]),
    ...[pick.lat, pick.lon, far.lon].map(number),
  ];
}

function expectClean(text: string, from: string, allPicks: Planted[]): void {
  for (const pick of allPicks) for (const pattern of forbidden(pick)) expect(text, `${from} gave away ${pattern}`).not.toMatch(pattern);
}

const everything = async (response: Response) =>
  [response.status, response.statusText, ...[...response.headers].map((pair) => pair.join(': ')), await response.text()].join('\n');

async function digTo(visitor: Visitor, target: LatLon) {
  const dig = (await (await visitor.post('/api/digs', { origin: antipode(target) })).json()) as DigResponse;
  vi.setSystemTime(Date.now() + 5000);
  const response = await visitor.post(`/api/digs/${dig.digId}/surface`);
  return { digId: dig.digId, text: await everything(response.clone()), answer: (await response.json()) as SurfaceResponse };
}

/** A player who has dug three times and missed, once by ten kilometres. */
async function seeker(): Promise<{ visitor: Visitor; digIds: string[] }> {
  const visitor = new Visitor();
  const digIds: string[] = [];
  for (const point of POINTS.slice(0, 3)) digIds.push((await digTo(visitor, point)).digId);
  return { visitor, digIds };
}

describe('the leak test', () => {
  it('knows every route', () => {
    const paths = ROUTES.map((route) => `${route.method} ${route.path}`);
    for (const path of ['GET /api/daily', 'POST /api/digs', 'GET /api/place', 'GET /api/health', 'GET /api/stickers/:artId.svg']) expect(paths).toContain(path);
  });

  it('gets nothing out of any route, however it is asked', { timeout: 60_000 }, async () => {
    // Somebody else has already found and peeled it. That must not show either.
    const finder = new Visitor();
    const found = await digTo(finder, at);
    expect(found.answer.daily.status).toBe('found');
    expect((await finder.post('/api/daily/claim', { digId: found.digId })).status).toBe(200);
    const { visitor, digIds } = await seeker();
    const ids = [...digIds, found.digId, 'x'.repeat(22), 'daily', `daily:${TODAY}`, 'madison', '1', '..%2F..%2Fdaily', '%00', '%E0%A4%A', "'%20OR%201=1--"];

    const queries = ['', '?day=2026-12-24', '?day=2026-12-25', '?debug=1&trace=true', '?lat=&lon=', '?lat=999&lon=x', ...POINTS.map((point) => `?lat=${point.lat}&lon=${point.lon}`), '?placeId=daily', '?placeId=gn:3117735&lang=en', '?stamps=0'];
    const bodies: unknown[] = [
      undefined,
      {},
      { origin: POINTS[1] },
      { origin: 'daily' },
      { level: 99 },
      { digId: digIds[0] },
      { digId: found.digId },
      { day: TODAY, reason: 'x', force: true },
      { id: 'daily', x: 0.5, y: 0.5 },
      { placeId: 'gn:3117735', topicPath: ['history'] },
      { version: 1, stickers: [{ id: `daily:${TODAY}`, x: 0.5, y: 0.5, tilt: 0 }] },
      { key: 'six words that are not right' },
      ['not', 'an', 'object'],
    ];

    const answers = new Map<number, number>();
    const read = async (response: Response) => {
      answers.set(response.status, (answers.get(response.status) ?? 0) + 1);
      return everything(response);
    };
    const paths = [...new Set(ROUTES.map((route) => route.path))];
    for (const path of paths) {
      const withIds = path.includes(':') ? ids.map((id) => path.replace(/:\w+/, id)) : [path];
      for (const address of withIds) {
        for (const who of [new Visitor(), visitor]) {
          const { cookie } = who;
          for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH']) {
            for (const query of method === 'GET' ? queries : ['']) {
              const response = await who.send(method, address + query);
              if (method === 'HEAD') expect(await response.clone().text()).toBe('');
              expectClean(await read(response), `${method} ${address}${query}`, picks);
            }
          }
          for (const body of bodies) {
            for (const headers of [{}, { Origin: 'https://elsewhere.test' }] as Record<string, string>[]) {
              expectClean(await read(await who.send('POST', address, body, headers)), `POST ${address} ${JSON.stringify(body)}`, picks);
            }
          }
          // Deleting comes last, and the seeker goes on with the passport they had.
          if (who !== visitor) expectClean(await everything(await who.send('DELETE', address, {})), `DELETE ${address}`, picks);
          who.cookie = cookie;
        }
      }
    }
    // The routes themselves answered, not a limit in front of them.
    expect([...answers.values()].reduce((a, b) => a + b, 0)).toBeGreaterThan(500);
    expect(answers.get(200)).toBeGreaterThan(50);
    expect(answers.get(429) ?? 0).toBeLessThan(20);
    expectClean(printed.join('\n'), 'the log', picks);
  });

  it('never lets out an exact distance, only a rounded one', async () => {
    const { visitor, digIds } = await seeker();
    const me = await everything(await visitor.get('/api/daily/me'));
    const again = await Promise.all(digIds.map(async (id) => everything(await visitor.post(`/api/digs/${id}/surface`))));
    const rows = await testEnv.GAME.prepare('SELECT distance_km AS km FROM digs WHERE distance_km IS NOT NULL').all<{ km: number }>();
    expect(rows.results).toHaveLength(3);
    for (const { km } of rows.results) {
      for (const text of [me, ...again, printed.join('\n')]) {
        expect(text).not.toContain(km.toFixed(1));
        expect(text).not.toMatch(new RegExp(`\\b${Math.round(km)}\\b`));
      }
    }
    // The near miss, 264 km off, is told so to two figures. Nothing is ever less than the radius.
    expect(me).toContain('"distanceKm":260');
    expect([...me.matchAll(/"distanceKm":(\d+)/g)].every(([, km]) => Number(km) >= 250 && String(Number(km)).replace(/0+$/, '').length <= 2)).toBe(true);
  });

  it('gives a hint only to the player who opened it', async () => {
    const texts = picks[0].hints.map((hint) => hint.text);
    const reader = new Visitor();
    await reader.post('/api/daily/hints', { level: 1 });
    const own = await (await reader.get('/api/daily/me')).text();
    expect(own).toContain(texts[0]);
    for (const text of texts.slice(1)) expect(own).not.toContain(text);
    const { visitor } = await seeker();
    for (const path of ['/api/daily', '/api/daily/me']) for (const text of texts) expect(await (await visitor.get(path)).text()).not.toContain(text);
    expect(await (await visitor.post('/api/daily/hints', { level: 3 })).text()).not.toContain(texts[2]);
  });

  it('keeps quiet after an ocean sticker has been found but not swum for', async () => {
    await testEnv.GAME.prepare('UPDATE daily SET is_ocean = 1, lat = -30, lon = 80 WHERE day = ?').bind(TODAY).run();
    const { text, answer } = await digTo(new Visitor(), { lat: -30.5, lon: 80.5 });
    expect(answer.daily).toEqual({ status: 'ashore' });
    expectClean(text, 'ashore', picks);
  });

  it('says nothing when the database or the art store fails halfway', async () => {
    const { visitor } = await seeker();
    const dig = (await (await visitor.post('/api/digs', { origin: antipode(at) })).json()) as DigResponse;
    vi.setSystemTime(Date.now() + 5000);
    const loud = new Error(`D1_ERROR near ${SECRET.place} ${SECRET.placeId} (${at.lat}, ${at.lon})`);
    vi.spyOn(testEnv.GAME, 'batch').mockRejectedValue(loud);
    vi.spyOn(testEnv.ART, 'get').mockRejectedValue(loud);
    expectClean(await everything(await visitor.post(`/api/digs/${dig.digId}/surface`)), 'a failed surfacing', picks);
    expectClean(await everything(await visitor.get(`/api/stickers/${'x'.repeat(22)}.svg`)), 'failed art', picks);
    vi.spyOn(testEnv.GAME, 'prepare').mockImplementation(() => { throw loud; });
    for (const path of ['/api/daily', '/api/daily/me', '/api/health']) expectClean(await everything(await visitor.get(path)), `${path}, failing`, picks);
    expectClean(await everything(await visitor.post(`/api/digs/${dig.digId}/surface`)), 'a failed surfacing', picks);
    expect(printed.length).toBeGreaterThan(0);
    expectClean(printed.join('\n'), 'the log', picks);
  });

  it('says nothing in the log while picking', async () => {
    await clearGame();
    for (const cron of ['0 12 * * *', '0 23 * * *']) {
      await runScheduled(cron, new Date(`${TODAY}T12:00:00Z`), testEnv, { waitUntil: () => {} }).catch(() => {});
    }
    const chosen = await testEnv.GAME.prepare('SELECT place_name, place_id, country, art_id FROM daily').all<Record<string, string>>();
    expect(chosen.results.length).toBeGreaterThanOrEqual(8);
    expect(printed.length).toBeGreaterThan(0);
    const log = printed.join('\n').toLowerCase();
    for (const row of chosen.results) for (const value of Object.values(row)) expect(log).not.toContain(value.toLowerCase());
  });
});

describe('two worlds that differ only in where the sticker is', () => {
  const MADRID: Partial<Planted> = { placeId: 'gn:3117735', place: 'Madrid', country: 'Spain', lat: 40.4165, lon: -3.7026 };
  const NAIROBI: Partial<Planted> = { placeId: 'gn:184745', place: 'Nairobi', country: 'Kenya', lat: -1.2833, lon: 36.8167 };

  /** What a very curious visitor sees, with the random and personal parts blanked out. */
  async function explore(pick: Partial<Planted>): Promise<string[]> {
    vi.setSystemTime(new Date(`${TODAY}T10:00:00Z`));
    await clearGame();
    await plant(TODAY, pick);
    const visitor = new Visitor();
    const seen: string[] = [];
    const note = async (label: string, response: Response) => {
      const text = await everything(response);
      seen.push(`${label}\n${text.replace(/idig_player=[\w-]+/, 'idig_player=…').replace(/"digId":"[\w-]+"/, '"digId":"…"').replace(/"distanceKm":\d+,"trend":"\w+"/g, '"distanceKm":…')}`);
    };
    for (const method of ['GET', 'HEAD']) for (const path of ['/api/daily', '/api/daily/me', '/api/health']) await note(`${method} ${path}`, await visitor.send(method, path));
    // Looking straight at either place, near it, and at everything stored about it.
    for (const { lat, lon, placeId } of [MADRID, NAIROBI] as Planted[]) {
      for (const d of [0, 0.01, 1, 2.2, 2.4]) {
        await note(`place +${d}`, await visitor.get(`/api/place?lat=${lat + d}&lon=${lon}`));
        await note(`coast +${d}`, await visitor.get(`/api/coast?lat=${lat + d}&lon=${lon}`));
      }
      await note('cards', await visitor.get(`/api/cards?placeId=${placeId}`));
      // Dropping the explorer on the sticker itself: the wrong end of the tunnel, and nothing happens.
      const dig = await visitor.post('/api/digs', { origin: { lat, lon } });
      const { digId } = (await dig.clone().json()) as DigResponse;
      await note('dig', dig);
      await note('too soon', await visitor.post(`/api/digs/${digId}/surface`));
      vi.setSystemTime(Date.now() + 5000);
      await note('surface', await visitor.post(`/api/digs/${digId}/surface`));
    }
    await note('hint', await visitor.post('/api/daily/hints', { level: 1 }));
    return seen;
  }

  it('look exactly the same from outside', async () => {
    const [one, other] = [await explore(MADRID), await explore(NAIROBI)];
    expect(one.length).toBeGreaterThan(30);
    expect(other).toEqual(one);
  });
});

/** Kept honest: if the checks above could not see a leak, they would prove nothing. */
describe('the checks themselves', () => {
  it('would notice each kind of secret', () => {
    const pick = picks[0];
    for (const text of [`x ${pick.place.toUpperCase()} y`, pick.placeId, `/api/stickers/${pick.artId}.svg`, `{"lat":${pick.lat}}`, `lon=${pick.lon}`, `from ${antipode(pick).lon}`]) {
      expect(() => expectClean(text, 'test', [pick]), text).toThrow();
    }
    expect(distanceKm(at, NEAR_MISS)).toBeGreaterThan(250);
    expect(testCtx().env).toBe(testEnv);
  });
});

