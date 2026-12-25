import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyResult, SurfaceResponse } from '../../shared/contracts';

/** The browser's side of a dig, with the server's answers made up. */
type Answer = { status: number; body: unknown };
let answers: Record<string, Answer[]>;
let asked: string[];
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
  stored = new Map();
  answers = { '/api/digs': [ok({ digId: 'd1', day, destination: { lat: 0, lon: 0 } })] };
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname;
    asked.push(path);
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

  it('is let go once it is too late to take it', async () => {
    const daily = await find();
    answers['/api/daily/claim'] = [refused(409, 'too_late')];
    expect(await daily.peel({ digId: 'd1' })).toBe(false);
    expect(stored.has('idig:unpeeled:v1')).toBe(false);
  });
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
