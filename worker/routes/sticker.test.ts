import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyResponse, DigResponse, MyDailyResponse, SurfaceResponse, SwimResponse } from '../../shared/contracts.js';
import { antipode } from '../../shared/geo.js';
import type { LatLon } from '../../shared/types.js';
import { clearGame, plant, quietWikimedia } from '../../server/daily/testing.js';
import { testEnv, Visitor } from '../../test/helpers.js';

const DAY = '2026-12-24';
const at = (time: string, day = DAY) => vi.setSystemTime(new Date(`${day}T${time}Z`));
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

const MADRID: LatLon = { lat: 40.4165, lon: -3.7026 };
/** 780 km from Madrid, and the nearest of the test places to it. */
const LISBON_AND_BEYOND: LatLon = { lat: 38, lon: -12.4 };
/** Open water, by the test places' reckoning. */
const MID_INDIAN: LatLon = { lat: -30, lon: 80 };

const json = async <T>(response: Response): Promise<T> => (await response.json()) as T;

/** Digs so as to come out at a point, and surfaces there. */
async function digTo(visitor: Visitor, target: LatLon) {
  const dig = await json<DigResponse>(await visitor.post('/api/digs', { origin: antipode(target) }));
  later(9000);
  const response = await visitor.post(`/api/digs/${dig.digId}/surface`);
  return { dig, response, answer: await json<SurfaceResponse>(response.clone()) };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at('10:00:00');
  quietWikimedia();
  await clearGame();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('POST /api/digs', () => {
  it('works out the antipode and makes a player', async () => {
    const visitor = new Visitor();
    const response = await visitor.post('/api/digs', { origin: { lat: 43.07471, lon: -89.38423 } });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response.headers.get('Set-Cookie')).toContain('idig_player=');
    expect(await response.json()).toEqual({ digId: expect.stringMatching(/^[\w-]{22}$/), day: DAY, destination: { lat: -43.0747, lon: 90.6158 } });

    const second = await visitor.post('/api/digs', { origin: { lat: 0, lon: 0 } });
    expect(second.headers.get('Set-Cookie')).toBeNull();
    expect(await second.json()).toMatchObject({ destination: { lat: 0, lon: -180 } });
    expect(await testEnv.GAME.prepare('SELECT digs FROM players').first()).toEqual({ digs: 2 });
  });

  it.each([{}, { origin: null }, { origin: 'Madrid' }, { origin: { lat: 91, lon: 0 } }, { origin: { lat: 1 } }, { origin: { lat: '', lon: 1 } }])(
    'refuses %j without making a player',
    async (body) => {
      const response = await new Visitor().post('/api/digs', body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: 'bad_request' });
      expect(await testEnv.GAME.prepare('SELECT count(*) AS n FROM players').first()).toEqual({ n: 0 });
    },
  );

  it('is one dig however often the same request is sent, even at once', async () => {
    const visitor = new Visitor();
    await visitor.get('/api/daily');
    const body = { origin: antipode(MADRID), requestId: 'a-request-of-my-own' };
    const first = await json<DigResponse>(await visitor.post('/api/digs', body));
    later(4000);
    const again = await Promise.all(Array.from({ length: 3 }, () => visitor.post('/api/digs', body)));
    for (const one of again) expect(await json(one)).toEqual(first);

    const together = await Promise.all(Array.from({ length: 4 }, () => visitor.post('/api/digs', { ...body, requestId: 'another-of-my-requests' })));
    const ids = await Promise.all(together.map(async (one) => (await json<DigResponse>(one)).digId));
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).not.toBe(first.digId);
    expect(await testEnv.GAME.prepare('SELECT digs, (SELECT count(*) FROM digs) AS stored FROM players').first()).toEqual({ digs: 2, stored: 2 });
  });

  it('keeps the day of a dig whose answer was lost just before midnight', async () => {
    const visitor = new Visitor();
    await visitor.post('/api/digs', { origin: MADRID });
    at('23:59:58');
    const body = { origin: MADRID, requestId: 'just-before-midnight' };
    const first = await json<DigResponse>(await visitor.post('/api/digs', body));
    later(5000);
    expect(await json(await visitor.post('/api/digs', body))).toEqual(first);
    expect(first.day).toBe(DAY);
  });

  it('never gives one player another’s dig for sending the same id', async () => {
    const body = { origin: antipode(MADRID), requestId: 'somebody-elses-request' };
    const [one, two] = [new Visitor(), new Visitor()];
    const mine = await json<DigResponse>(await one.post('/api/digs', body));
    const theirs = await json<DigResponse>(await two.post('/api/digs', { ...body, origin: { lat: 1, lon: 1 } }));
    expect(theirs.digId).not.toBe(mine.digId);
    expect(theirs.destination).toEqual({ lat: -1, lon: -179 });
    later(9000);
    expect((await two.post(`/api/digs/${mine.digId}/surface`)).status).toBe(404);
    expect((await one.post(`/api/digs/${mine.digId}/surface`)).status).toBe(200);
  });

  it.each(['short', 'x'.repeat(65), 'has spaces in it, sadly', 7, null])('refuses %j as a request id', async (requestId) => {
    expect((await new Visitor().post('/api/digs', { origin: MADRID, requestId })).status).toBe(400);
  });

  it('stops a flood, and says when to come back', async () => {
    const visitor = new Visitor();
    for (let i = 0; i < 30; i++) expect((await visitor.post('/api/digs', { origin: MADRID })).status).toBe(200);
    const refused = await visitor.post('/api/digs', { origin: MADRID });
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await refused.json()).toMatchObject({ error: 'rate_limited' });
    expect((await new Visitor().post('/api/digs', { origin: MADRID })).status).toBe(200);
    later(601_000);
    expect((await visitor.post('/api/digs', { origin: MADRID })).status).toBe(200);
  });
});

describe('POST /api/digs/:digId/surface', () => {
  it('waits for the dig, and gives up on an old one', async () => {
    const visitor = new Visitor();
    const { digId } = await json<DigResponse>(await visitor.post('/api/digs', { origin: MADRID }));
    const soon = await visitor.post(`/api/digs/${digId}/surface`);
    expect(soon.status).toBe(409);
    expect(soon.headers.get('Retry-After')).toBe('1');
    expect(await soon.json()).toMatchObject({ error: 'too_soon' });
    later(31 * 60_000);
    const old = await visitor.post(`/api/digs/${digId}/surface`);
    expect(old.status).toBe(409);
    expect(await old.json()).toMatchObject({ error: 'wrong_state' });
  });

  it('gives a stamp, a rounded distance and a trend', async () => {
    await plant(DAY);
    const visitor = new Visitor();
    const { answer } = await digTo(visitor, { lat: 35.69, lon: 139.69 });
    expect(answer).toEqual({
      stamp: { placeId: 'gn:1850147', name: 'Tokyo', country: 'Japan', isOcean: false, firstVisit: DAY, visits: 1 },
      isNewStamp: true,
      daily: { status: 'missed', distanceKm: 11000, trend: 'first' },
    });
    expect((await digTo(visitor, { lat: 4.6, lon: -74 })).answer.daily).toEqual({ status: 'missed', distanceKm: 8000, trend: 'warmer' });
    expect((await digTo(visitor, { lat: 4.7, lon: -74 })).answer.daily).toEqual({ status: 'missed', distanceKm: 8000, trend: 'same' });
    expect((await digTo(visitor, { lat: -43, lon: 172 })).answer.daily).toEqual({ status: 'missed', distanceKm: 20000, trend: 'colder' });
    expect((await digTo(visitor, LISBON_AND_BEYOND)).answer.daily).toEqual({ status: 'missed', distanceKm: 800, trend: 'warmer' });
  });

  it('never gives a distance shorter than the radius, and finds the sticker inside it', async () => {
    await plant(DAY);
    // One degree of latitude is 111.2 km here: 2.26 degrees is 251 km, 2.24 is 249.
    const outside = await digTo(new Visitor(), { lat: MADRID.lat + 2.26, lon: MADRID.lon });
    expect(outside.answer.daily).toEqual({ status: 'missed', distanceKm: 250, trend: 'first' });
    const inside = await digTo(new Visitor(), { lat: MADRID.lat + 2.24, lon: MADRID.lon });
    expect(inside.answer.daily).toEqual({
      status: 'found',
      sticker: { image: expect.stringMatching(/^\/api\/stickers\/[\w-]{22}\.svg$/), place: 'Madrid', day: DAY },
    });
  });

  it('gives the first answer however often it is asked, even at once', async () => {
    await plant(DAY);
    const visitor = new Visitor();
    const { dig, answer } = await digTo(visitor, MID_INDIAN);
    await digTo(visitor, { lat: 35.69, lon: 139.69 });
    later(60 * 60_000);
    expect(await json(await visitor.post(`/api/digs/${dig.digId}/surface`))).toEqual(answer);

    const { digId } = await json<DigResponse>(await visitor.post('/api/digs', { origin: antipode(MID_INDIAN) }));
    later(9000);
    const many = await Promise.all(Array.from({ length: 5 }, () => visitor.post(`/api/digs/${digId}/surface`)));
    const answers = await Promise.all(many.map((response) => json<SurfaceResponse>(response)));
    for (const one of answers) expect(one).toEqual(answers[0]);
    expect(answers[0].stamp.visits).toBe(2);
  });

  it('counts a dig for the day it started, across midnight', async () => {
    await plant(DAY);
    await plant('2026-12-25', { place: 'Tokyo', country: 'Japan', lat: 35.6895, lon: 139.6917 });
    at('23:59:55');
    const visitor = new Visitor();
    const { answer, dig } = await digTo(visitor, MADRID);
    expect(new Date().toISOString().slice(0, 10)).toBe('2026-12-25');
    expect(answer.daily).toMatchObject({ status: 'found', sticker: { place: 'Madrid', day: DAY } });
    expect(answer.stamp.firstVisit).toBe(DAY);
    expect((await visitor.post('/api/daily/claim', { digId: dig.digId })).status).toBe(200);
    // The new day has its own sticker, still to be found.
    expect((await digTo(visitor, MADRID)).answer.daily).toMatchObject({ status: 'missed' });
  });

  it('is not upset by a sticker that comes late', async () => {
    await plant('2026-12-23', { place: 'Tokyo', country: 'Japan', lat: 35.6895, lon: 139.6917 });
    const visitor = new Visitor();
    at('23:59:55', '2026-12-23');
    const yesterdays = await json<DigResponse>(await visitor.post('/api/digs', { origin: antipode({ lat: 35.7, lon: 139.7 }) }));
    at('00:04:00');
    const early = await digTo(visitor, MADRID);
    expect(early.answer.daily).toEqual({ status: 'none' });
    const underWay = await json<DigResponse>(await visitor.post('/api/digs', { origin: antipode(MADRID) }));

    at('00:05:10');
    await plant(DAY);
    // Under way when it came: measured from it. Finished before it came: the answer stays. Begun yesterday: still yesterday's.
    const surfaced = await json<SurfaceResponse>(await visitor.post(`/api/digs/${underWay.digId}/surface`));
    expect(surfaced.daily).toMatchObject({ status: 'found', sticker: { day: DAY } });
    expect(await json(await visitor.post(`/api/digs/${early.dig.digId}/surface`))).toEqual(early.answer);
    const late = await json<SurfaceResponse>(await visitor.post(`/api/digs/${yesterdays.digId}/surface`));
    expect(late.daily).toMatchObject({ status: 'found', sticker: { place: 'Tokyo', day: '2026-12-23' } });
    expect((await visitor.post('/api/daily/claim', { digId: underWay.digId })).status).toBe(200);
  });

  it('still stamps when there is no sticker', async () => {
    expect((await digTo(new Visitor(), MADRID)).answer).toMatchObject({ isNewStamp: true, daily: { status: 'none' } });
  });

  it('hides other people’s digs, and asks for a passport', async () => {
    const { dig } = await digTo(new Visitor(), MADRID);
    for (const step of ['surface', 'swim']) {
      expect((await new Visitor().post(`/api/digs/${dig.digId}/${step}`)).status).toBe(401);
      const other = new Visitor();
      await other.post('/api/digs', { origin: MADRID });
      expect((await other.post(`/api/digs/${dig.digId}/${step}`)).status).toBe(404);
      expect((await other.post(`/api/digs/nothing/${step}`)).status).toBe(404);
    }
  });
});

describe('POST /api/digs/:digId/swim', () => {
  const sea = { isOcean: true, placeId: 'sea:indian-ocean', place: 'Indian Ocean', country: '', ...MID_INDIAN };

  it('finds a sticker that washed ashore, and stamps the coast', async () => {
    await plant(DAY, sea);
    const visitor = new Visitor();
    const { dig, answer } = await digTo(visitor, { lat: -31, lon: 81 });
    expect(answer).toMatchObject({ stamp: { isOcean: true }, daily: { status: 'ashore' } });
    expect((await visitor.post('/api/daily/claim', { digId: dig.digId })).status).toBe(409);

    const swum = await visitor.post(`/api/digs/${dig.digId}/swim`);
    expect(swum.status).toBe(200);
    const body = await json<SwimResponse>(swum);
    expect(body).toMatchObject({
      place: { isOcean: false },
      distanceKm: expect.any(Number),
      stamp: { isOcean: false, visits: 1 },
      isNewStamp: true,
      daily: { status: 'found', sticker: { place: 'Indian Ocean', day: DAY } },
    });
    expect(body.stamp.placeId).toBe(body.place.placeId);
    // Both steps go on giving their first answers.
    expect(await json(await visitor.post(`/api/digs/${dig.digId}/swim`))).toEqual(body);
    expect(await json(await visitor.post(`/api/digs/${dig.digId}/surface`))).toEqual(answer);
    expect((await visitor.post('/api/daily/claim', { digId: dig.digId })).status).toBe(200);
  });

  it('finds it straight away for someone who came up on an island there', async () => {
    await plant(DAY, { ...sea, lat: 40, lon: -4 });
    expect((await digTo(new Visitor(), MADRID)).answer.daily).toMatchObject({ status: 'found' });
  });

  it('changes nothing about a miss', async () => {
    await plant(DAY);
    const visitor = new Visitor();
    const { dig, answer } = await digTo(visitor, MID_INDIAN);
    const swum = await json<SwimResponse>(await visitor.post(`/api/digs/${dig.digId}/swim`));
    expect(swum.daily).toEqual(answer.daily);
  });

  it('is refused on land and before surfacing', async () => {
    const visitor = new Visitor();
    const { digId } = await json<DigResponse>(await visitor.post('/api/digs', { origin: antipode(MID_INDIAN) }));
    expect((await visitor.post(`/api/digs/${digId}/swim`)).status).toBe(409);
    const { dig } = await digTo(visitor, MADRID);
    const response = await visitor.post(`/api/digs/${dig.digId}/swim`);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'wrong_state' });
  });
});

describe('GET /api/daily', () => {
  it('says that there is a sticker and gives yesterday’s answer, nothing more', async () => {
    await plant('2026-12-23', { place: 'Tokyo', country: 'Japan' });
    await plant(DAY);
    const response = await new Visitor().get('/api/daily');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(await response.json()).toEqual({
      day: DAY,
      live: true,
      endsAt: '2026-12-25T00:00:00.000Z',
      yesterday: { day: '2026-12-23', place: 'Tokyo', country: 'Japan' },
    });
  });

  it('is never cached past midnight, and changes with the date alone', async () => {
    await plant(DAY);
    await plant('2026-12-25', { place: 'Tokyo' });
    at('23:59:40');
    expect((await new Visitor().get('/api/daily')).headers.get('Cache-Control')).toBe('public, max-age=20');
    at('23:59:59.900');
    expect((await new Visitor().get('/api/daily')).headers.get('Cache-Control')).toBe('public, max-age=0');
    at('00:00:00', '2026-12-25');
    expect(await json<DailyResponse>(await new Visitor().get('/api/daily'))).toMatchObject({ day: '2026-12-25', live: true, yesterday: { place: 'Madrid' } });
  });

  it('gives an empty development database a sticker by itself', async () => {
    const body = await json<DailyResponse>(await new Visitor().get('/api/daily'));
    expect(body.live).toBe(true);
    expect(body.yesterday).not.toBeNull();
  });

  it('says there is none when there is none', async () => {
    vi.spyOn(testEnv, 'ENVIRONMENT', 'get').mockReturnValue('staging');
    expect(await json(await new Visitor().get('/api/daily'))).toMatchObject({ day: DAY, live: false, yesterday: null });
    vi.restoreAllMocks();
  });
});

describe('hints', () => {
  const open = (visitor: Visitor, level: unknown) => visitor.post('/api/daily/hints', { level });

  it('open one, two, three in order, and four any time after one', async () => {
    await plant(DAY);
    const visitor = new Visitor();
    expect((await open(visitor, 2)).status).toBe(409);
    expect((await open(visitor, 4)).status).toBe(409);
    // Nobody is given a passport for a hint they did not get.
    expect(visitor.cookie).toBeNull();
    const first = await open(visitor, 1);
    expect(first.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await first.json()).toEqual({ level: 1, kind: 'region', text: 'Hint one text.' });
    expect(visitor.cookie).not.toBeNull();
    const early = await open(visitor, 3);
    expect(early.status).toBe(409);
    expect(await early.json()).toMatchObject({ error: 'not_offered' });
    expect((await open(visitor, 4)).status).toBe(200);
    expect((await open(visitor, 3)).status).toBe(409);
    expect((await open(visitor, 2)).status).toBe(200);
    expect((await open(visitor, 3)).status).toBe(200);
    expect(await (await open(visitor, 1)).json()).toMatchObject({ level: 1 });
    const me = await json<MyDailyResponse>(await visitor.get('/api/daily/me'));
    expect(me.hints.map((hint) => hint.level)).toEqual([1, 2, 3, 4]);
  });

  it('are not there on a day without a sticker', async () => {
    expect((await open(new Visitor(), 1)).status).toBe(409);
  });

  it.each([0, 5, '1', null, 1.5, undefined])('refuse level %j', async (level) => {
    await plant(DAY);
    expect((await open(new Visitor(), level)).status).toBe(400);
  });
});

describe('GET /api/daily/me', () => {
  it('needs a passport', async () => {
    const response = await new Visitor().get('/api/daily/me');
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'no_player' });
  });

  it('lists the day’s misses, newest first, and what was found', async () => {
    await plant(DAY);
    const visitor = new Visitor();
    await digTo(visitor, { lat: 35.69, lon: 139.69 });
    await digTo(visitor, LISBON_AND_BEYOND);
    const { dig } = await digTo(visitor, MADRID);
    expect(await json(await visitor.get('/api/daily/me'))).toEqual({
      day: DAY,
      hints: [],
      misses: [
        { surfacedAt: { lat: 38, lon: -12.4 }, distanceKm: 800 },
        { surfacedAt: { lat: 35.69, lon: 139.69 }, distanceKm: 11000 },
      ],
      foundWith: dig.digId,
      claimed: false,
      unpeeled: [{ digId: dig.digId, sticker: { image: expect.stringMatching(/^\/api\/stickers\//), place: 'Madrid', day: DAY } }],
    });
    await visitor.post('/api/daily/claim', { digId: dig.digId });
    expect(await json(await visitor.get('/api/daily/me'))).toMatchObject({ claimed: true, unpeeled: [] });
    at('00:00:01', '2026-12-25');
    expect(await json(await visitor.get('/api/daily/me'))).toEqual({ day: '2026-12-25', hints: [], misses: [], foundWith: null, claimed: false, unpeeled: [] });
  });

  it('remembers every find until it is peeled or its 48 hours are up', async () => {
    const tokyo = { lat: 35.6895, lon: 139.6917 };
    await plant(DAY);
    await plant('2026-12-25', { place: 'Tokyo', country: 'Japan', ...tokyo });
    const visitor = new Visitor();
    const waiting = async (who = visitor) => (await json<MyDailyResponse>(await who.get('/api/daily/me'))).unpeeled.map(({ sticker }) => sticker.place);
    const first = await digTo(visitor, MADRID);
    at('10:00:00', '2026-12-25');
    await digTo(visitor, tokyo);
    expect(await waiting()).toEqual(['Tokyo', 'Madrid']);

    // Nobody else hears of them.
    const other = new Visitor();
    await digTo(other, MID_INDIAN);
    expect(await waiting(other)).toEqual([]);

    // Reported for exactly as long as it can be claimed.
    at('23:59:59', '2026-12-26');
    expect(await waiting()).toEqual(['Tokyo', 'Madrid']);
    at('00:00:00', '2026-12-27');
    expect(await waiting()).toEqual(['Tokyo']);
    expect((await visitor.post('/api/daily/claim', { digId: first.dig.digId })).status).toBe(409);
    const [{ digId }] = (await json<MyDailyResponse>(await visitor.get('/api/daily/me'))).unpeeled;
    expect((await visitor.post('/api/daily/claim', { digId })).status).toBe(200);
    expect(await waiting()).toEqual([]);
  });
});

describe('POST /api/daily/claim', () => {
  const claim = (visitor: Visitor, digId: unknown) => visitor.post('/api/daily/claim', { digId });

  it('puts the sticker in the passport, once, however many tabs ask', async () => {
    const pick = await plant(DAY);
    const visitor = new Visitor();
    const { dig } = await digTo(visitor, MADRID);
    const foundAt = new Date().toISOString();
    later(5000);
    const answers = await Promise.all(Array.from({ length: 5 }, async () => json(await claim(visitor, dig.digId))));
    expect(answers[0]).toEqual({
      sticker: expect.objectContaining({ id: `daily:${DAY}`, kind: 'daily', day: DAY, place: 'Madrid', image: `/api/stickers/${pick.artId}.svg`, foundAt }),
    });
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(await testEnv.GAME.prepare('SELECT count(*) AS n FROM stickers').first()).toEqual({ n: 1 });
    // Digging again that day has nothing left to find.
    expect((await digTo(visitor, MADRID)).answer.daily).toEqual({ status: 'claimed' });
  });

  it('accepts any of the digs that found it', async () => {
    await plant(DAY);
    const visitor = new Visitor();
    await digTo(visitor, MADRID);
    const second = await digTo(visitor, { lat: 41, lon: -4 });
    expect((await claim(visitor, second.dig.digId)).status).toBe(200);
  });

  it('refuses a dig that missed, has not surfaced, or is somebody else’s', async () => {
    await plant(DAY);
    const finder = new Visitor();
    const found = await digTo(finder, MADRID);
    const visitor = new Visitor();
    expect((await claim(visitor, found.dig.digId)).status).toBe(401);
    const missed = await digTo(visitor, MID_INDIAN);
    expect((await claim(visitor, found.dig.digId)).status).toBe(404);
    expect((await claim(visitor, missed.dig.digId)).status).toBe(409);
    const { digId } = await json<DigResponse>(await visitor.post('/api/digs', { origin: antipode(MADRID) }));
    expect((await claim(visitor, digId)).status).toBe(409);
    for (const bad of [undefined, 5, '', null]) expect((await claim(visitor, bad)).status).toBe(400);
    expect(await testEnv.GAME.prepare('SELECT count(*) AS n FROM stickers').first()).toEqual({ n: 0 });
  });

  it('lets a found sticker be peeled until 48 hours after its day, and no longer', async () => {
    await plant(DAY);
    const [inTime, tooLate] = [new Visitor(), new Visitor()];
    const [a, b] = [await digTo(inTime, MADRID), await digTo(tooLate, MADRID)];
    at('23:59:59', '2026-12-26');
    expect((await claim(inTime, a.dig.digId)).status).toBe(200);
    at('00:00:00', '2026-12-27');
    expect((await claim(tooLate, b.dig.digId)).status).toBe(409);
    // Somebody who has it can still ask again.
    expect((await claim(inTime, a.dig.digId)).status).toBe(200);
  });

  it('can never bring back a day that was missed', async () => {
    await plant(DAY);
    await plant('2026-12-25', { place: 'Tokyo', lat: 35.6895, lon: 139.6917 });
    at('00:00:05', '2026-12-25');
    const visitor = new Visitor();
    const { dig, answer } = await digTo(visitor, MADRID);
    expect(answer.daily).toMatchObject({ status: 'missed' });
    expect((await claim(visitor, dig.digId)).status).toBe(409);
  });
});

describe('GET /api/stickers/:artId.svg', () => {
  it('serves the art for good, locked down', async () => {
    const pick = await plant(DAY);
    const response = await new Visitor().get(`/api/stickers/${pick.artId}.svg`);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/svg+xml');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'none'; style-src 'unsafe-inline'");
    expect(await response.text()).toContain('Sticker: Madrid, Spain');
  });

  it('answers the same for tomorrow’s art as for art that never was', async () => {
    const pick = await plant('2026-12-25');
    const [early, never] = [await new Visitor().get(`/api/stickers/${pick.artId}.svg`), await new Visitor().get(`/api/stickers/${'x'.repeat(22)}.svg`)];
    expect(early.status).toBe(404);
    expect([...early.headers]).toEqual([...never.headers]);
    expect(await early.text()).toBe(await never.text());
    expect((await new Visitor().get('/api/stickers/short.svg')).status).toBe(404);
    at('00:00:00', '2026-12-25');
    expect((await new Visitor().get(`/api/stickers/${pick.artId}.svg`)).status).toBe(200);
  });
});

describe('admin routes', () => {
  const key = { Authorization: 'Bearer test-admin-token' };
  const see = (query = '', headers: Record<string, string> = key) => new Visitor().send('GET', `/api/admin/daily${query}`, undefined, headers);

  it('show a pick to the staff only, tomorrow by default', async () => {
    const pick = await plant('2026-12-25', { hints: [{ level: 1, kind: 'region', text: 'A hint.' }] });
    for (const headers of [{}, { Authorization: 'Bearer wrong' }]) {
      const refused = await see('', headers as Record<string, string>);
      expect(refused.status).toBe(401);
      expect(await refused.json()).toMatchObject({ error: 'not_admin' });
    }
    const response = await see();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({
      day: '2026-12-25',
      state: 'upcoming',
      place: 'Madrid',
      at: MADRID,
      digFrom: { lat: -40.4165 },
      hints: [{ text: 'A hint.' }],
      art: { url: `/api/stickers/${pick.artId}.svg`, svg: expect.stringContaining('<svg') },
    });
    expect((await see(`?day=${DAY}`)).status).toBe(404);
    expect((await see('?day=tomorrow')).status).toBe(400);
  });

  it('skip a pick, and start the hunt again if it was live', async () => {
    const old = await plant(DAY);
    const post = (body: unknown, headers = key as Record<string, string>) => new Visitor().send('POST', '/api/admin/daily/skip', body, headers);
    const [finder, seeker] = [new Visitor(), new Visitor()];
    const found = await digTo(finder, MADRID);
    await digTo(seeker, MID_INDIAN);
    await seeker.post('/api/daily/hints', { level: 1 });

    expect((await post({ day: DAY, reason: 'x', force: true }, {})).status).toBe(401);
    expect((await post({ day: DAY, reason: 'x' })).status).toBe(409);
    const next = await json<{ place: string; at: LatLon }>(await post({ day: DAY, reason: 'In the news', force: true }));
    expect(next.place).not.toBe('Madrid');

    // The one who had found the old sticker still peels that one.
    expect(await json(await finder.post('/api/daily/claim', { digId: found.dig.digId }))).toMatchObject({
      sticker: { place: 'Madrid', image: `/api/stickers/${old.artId}.svg` },
    });
    // The other starts afresh: old distances would point at the wrong place.
    expect(await json(await seeker.get('/api/daily/me'))).toMatchObject({ hints: [], misses: [] });
    expect((await digTo(seeker, next.at)).answer.daily).toMatchObject({ status: 'found', sticker: { place: next.place } });
  });
});
