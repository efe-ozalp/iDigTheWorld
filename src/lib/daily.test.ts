import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyResult, SurfaceResponse } from '../../shared/contracts';

/** The browser's side of a dig, with the server's answers made up. */
type Answer = { status: number; body: unknown };
let answers: Record<string, Answer[]>;
let asked: string[];
let sent: unknown[];
let stored: Map<string, string>;

const ok = (body: unknown): Answer => ({ status: 200, body });
const refused = (status: number, code: string): Answer => ({ status, body: { error: code, message: '' } });
const surfaced = (daily: DailyResult) => ok({ stamp: {}, isNewStamp: true, daily } as unknown as SurfaceResponse);
const day = new Date().toISOString().slice(0, 10);
const found: DailyResult = { status: 'found', sticker: { image: '/api/stickers/abc.svg', place: 'Quito', day } };
const held = { id: `daily-${day}`, image: '/api/stickers/abc.svg', place: 'Quito', x: 0.5, y: 0.5, tilt: 0, kind: 'daily', day, foundAt: `${day}T10:00:00Z` };

async function load() {
  vi.resetModules();
  return import('./daily');
}

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  sent = [];
  stored = new Map();
  answers = { '/api/digs': [ok({ digId: 'd1', day, destination: { lat: 0, lon: 0 } })] };
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname;
    asked.push(path);
    if (path === '/api/digs') sent.push(JSON.parse(String(init?.body)));
    const list = answers[path];
    if (!list) throw new TypeError('Failed to fetch');
    const { status, body } = list.length > 1 ? list.shift()! : list[0];
    return Response.json(body, { status });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const count = (path: string) => asked.filter((one) => one === path).length;

describe('a dig', () => {
  it('asks again when the server says it is too soon', async () => {
    answers['/api/digs/d1/surface'] = [refused(409, 'too_soon'), surfaced({ status: 'missed', distanceKm: 3400, trend: 'first' })];
    const { reportDig } = await load();
    const answer = reportDig({ lat: 1, lon: 2 }).surface();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await answer).toMatchObject({ digId: 'd1', daily: { status: 'missed', distanceKm: 3400 } });
    expect(count('/api/digs/d1/surface')).toBe(2);
  });

  it('is asked about once, however often the page wants to know', async () => {
    answers['/api/digs/d1/surface'] = [surfaced({ status: 'none' })];
    const { reportDig } = await load();
    const report = reportDig({ lat: 1, lon: 2 });
    await Promise.all([report.surface(), report.surface()]);
    expect(count('/api/digs/d1/surface')).toBe(1);
  });

  it('answers null with the server down, and never throws', async () => {
    answers = {};
    const { reportDig } = await load();
    const report = reportDig({ lat: 1, lon: 2 });
    const both = Promise.all([report.surface(), report.swim()]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await both).toEqual([null, null]);
    expect(count('/api/digs')).toBe(3);
  });

  it('sends a lost start again as the same dig, and the next dig as another', async () => {
    answers['/api/digs'] = [refused(503, 'unavailable'), answers['/api/digs'][0]];
    answers['/api/digs/d1/surface'] = [surfaced({ status: 'none' })];
    const { reportDig } = await load();
    const first = reportDig({ lat: 1, lon: 2 }).surface();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await first).toMatchObject({ digId: 'd1' });
    await reportDig({ lat: 1, lon: 2 }).surface();
    const ids = (sent as { requestId: string }[]).map(({ requestId }) => requestId);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('does not send a refused start again', async () => {
    answers['/api/digs'] = [refused(429, 'rate_limited')];
    const { reportDig } = await load();
    expect(await reportDig({ lat: 1, lon: 2 }).surface()).toBeNull();
    expect(count('/api/digs')).toBe(1);
  });

  it('gives up on a refusal that will not change', async () => {
    answers['/api/digs/d1/surface'] = [refused(404, 'not_found')];
    const { reportDig } = await load();
    expect(await reportDig({ lat: 1, lon: 2 }).surface()).toBeNull();
    expect(count('/api/digs/d1/surface')).toBe(1);
  });
});

describe('a found sticker', () => {
  const find = async () => {
    answers['/api/digs/d1/surface'] = [surfaced(found)];
    const daily = await load();
    await daily.reportDig({ lat: 1, lon: 2 }).surface();
    // Surfacing asks where things stand. Let that finish, so the next time is a new question.
    await daily.refresh();
    return daily;
  };

  it('is remembered until it is peeled, then goes into the passport', async () => {
    const daily = await find();
    expect(stored.get('idig:unpeeled:v1')).toContain('Quito');
    answers['/api/daily/claim'] = [ok({ sticker: held })];
    expect(await daily.peel({ digId: 'd1' })).toBe(true);
    expect(stored.has('idig:unpeeled:v1')).toBe(false);
    expect([...stored.values()].join()).toContain('Quito');
  });

  it('stays where it is when the server cannot be reached', async () => {
    const daily = await find();
    expect(await daily.peel({ digId: 'd1' })).toBe(false);
    expect(stored.get('idig:unpeeled:v1')).toContain('Quito');
  });

  const on = (offset: number) => new Date(Date.parse(day) + offset * 86_400_000).toISOString().slice(0, 10);
  const kept = () => (JSON.parse(stored.get('idig:unpeeled:v1') ?? '[]') as { digId: string }[]).map(({ digId }) => digId);
  const other = (digId: string, offset: number) => ({ digId, sticker: { image: `/api/stickers/${digId}.svg`, place: 'Oslo', day: on(offset) } });
  /** What the server says when asked where things stand, on some day. */
  const standing = (offset: number, me: object = {}) => {
    answers['/api/daily'] = [ok({ day: on(offset), live: true, endsAt: `${on(offset + 1)}T00:00:00.000Z`, yesterday: null })];
    answers['/api/daily/me'] = [ok({ day: on(offset), hints: [], misses: [], foundWith: null, claimed: false, unpeeled: [], ...me })];
  };

  it.each([
    [404, 'not_found'],
    [409, 'wrong_state'],
  ])('is kept when the server answers %i, until its 48 hours are up', async (status, code) => {
    const daily = await find();
    answers['/api/daily/claim'] = [refused(status, code)];
    standing(0);
    expect(await daily.peel({ digId: 'd1' })).toBe(false);
    await daily.refresh();
    expect(kept()).toEqual(['d1']);
    standing(2);
    await daily.refresh();
    expect(kept()).toEqual(['d1']);
    standing(3);
    await daily.refresh();
    expect(kept()).toEqual([]);
  });

  it('does not push out one from another day, and the server adds any this browser forgot', async () => {
    stored.set('idig:unpeeled:v1', JSON.stringify([other('d0', -1)]));
    const daily = await find();
    expect(kept()).toEqual(['d1', 'd0']);
    standing(0, { unpeeled: [other('d9', -2)] });
    await daily.refresh();
    expect(kept()).toEqual(['d1', 'd0', 'd9']);
    // Peeling one leaves the others.
    answers['/api/daily/claim'] = [ok({ sticker: held })];
    expect(await daily.peel({ digId: 'd1' })).toBe(true);
    expect(kept()).toEqual(['d0', 'd9']);
  });

  it('makes way for a newer find of the same day, which may be the only one that can be claimed', async () => {
    stored.set('idig:unpeeled:v1', JSON.stringify([other('lost', 0)]));
    await find();
    expect(kept()).toEqual(['d1']);
  });

  it('does not come back when an answer from before the peel arrives after it', async () => {
    const daily = await find();
    answers['/api/daily/claim'] = [ok({ sticker: held })];
    await daily.peel({ digId: 'd1' });
    standing(0, { foundWith: 'd1', unpeeled: [{ digId: 'd1', sticker: found.sticker }] });
    await daily.refresh();
    expect(kept()).toEqual([]);
  });

  it('is still understood in the way it was stored before there could be several', async () => {
    stored.set('idig:unpeeled:v1', JSON.stringify(other('d0', -1)));
    await find();
    expect(kept()).toEqual(['d1', 'd0']);
  });
});

it('looks again within minutes on a day that has no sticker yet', async () => {
  // Well before midnight, or the usual look at midnight would come first.
  vi.setSystemTime(new Date(`${day}T00:01:00Z`));
  answers['/api/daily'] = [ok({ day, live: false, endsAt: new Date(Date.parse(day) + 86_400_000).toISOString(), yesterday: null })];
  answers['/api/daily/me'] = [refused(401, 'no_player')];
  const { refresh } = await load();
  await refresh();
  expect(count('/api/daily')).toBe(1);
  await vi.advanceTimersByTimeAsync(7 * 60_000);
  expect(count('/api/daily')).toBeGreaterThan(1);
});

describe('the time left', () => {
  it('rounds up to the minute and stops at nothing', async () => {
    const { timeLeft } = await load();
    const end = '2026-12-26T00:00:00.000Z';
    expect(timeLeft(end, Date.parse('2026-12-25T18:47:30Z'))).toEqual({ hours: 5, minutes: 13 });
    expect(timeLeft(end, Date.parse('2026-12-25T23:59:50Z'))).toEqual({ hours: 0, minutes: 1 });
    expect(timeLeft(end, Date.parse('2026-12-26T00:00:01Z'))).toEqual({ hours: 0, minutes: 0 });
  });
});
