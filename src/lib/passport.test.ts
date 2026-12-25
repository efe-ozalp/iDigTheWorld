import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PassportResponse, PassportSticker, Stamp } from '../../shared/contracts';

/** A stand-in for the server's half: one passport, or none, and a connection that can be cut. */
class FakeServer {
  passport: PassportResponse | null = null;
  online = true;
  calls: string[] = [];
  /** Runs once, after the server has answered but before the browser hears of it. */
  onTheWay: (() => void) | null = null;
  /** The permanent stickers it knows. Fewer after it has been set back to an older version. */
  known = ['madison'];

  create(stickers: PassportSticker[] = [], stamps: Stamp[] = []) {
    const player = { since: '2026-12-24', hasKey: false, digs: stamps.length };
    return (this.passport = { player, stickers, stamps, stampCount: stamps.length, nextStamps: null });
  }

  fetch = async (path: string, init: { method: string; body?: string }): Promise<Response> => {
    this.calls.push(`${init.method} ${path}`);
    if (!this.online) throw new TypeError('offline');
    const [status, body] = this.answer(init.method, path, init.body ? JSON.parse(init.body) : null);
    const response = new Response(body === null ? null : JSON.stringify(body), { status });
    this.onTheWay?.();
    this.onTheWay = null;
    return response;
  };

  answer(method: string, path: string, body: any): [number, unknown] {
    const nobody: [number, unknown] = [401, { error: 'no_player' }];
    switch (`${method} ${path.split('?')[0].replace(/stickers\/.*/, 'stickers/:id')}`) {
      case 'GET /api/player':
        return [200, { player: this.passport?.player ?? null }];
      case 'DELETE /api/player':
        this.passport = null;
        return [204, null];
      case 'GET /api/passport':
        return this.passport ? [200, this.passport] : nobody;
      case 'PATCH /api/passport/stickers/:id': {
        if (!this.passport) return nobody;
        const id = decodeURIComponent(path.split('/').pop()!);
        if (!this.passport.stickers.some((s) => s.id === id)) return [404, { error: 'not_found' }];
        this.passport = { ...this.passport, stickers: this.passport.stickers.map((s) => (s.id === id ? { ...s, ...body } : s)) };
        return [204, null];
      }
      case 'POST /api/passport/import': {
        const now = this.passport ?? this.create();
        const fresh = body.stickers.filter((s: { id: string }) => this.known.includes(s.id) && !now.stickers.some((h) => h.id === s.id));
        this.passport = { ...now, stickers: [...now.stickers, ...fresh.map((s: PassportSticker) => ({ ...MADISON, ...s }))] };
        return [200, this.passport];
      }
      default:
        return [404, { error: 'not_found' }];
    }
  }
}

const MADISON: PassportSticker = {
  id: 'madison', image: '/stickers/madison.png', place: 'Madison', x: 0.75, y: 0.5, tilt: -6, kind: 'collectible', foundAt: '2026-12-24T00:00:00.000Z',
};
const DAILY: PassportSticker = { ...MADISON, id: 'daily:2026-12-24', place: 'Nairobi', image: '/api/stickers/a.svg', kind: 'daily', day: '2026-12-24' };
const stamp = (placeId: string): Stamp => ({ placeId, name: placeId, country: '', isOcean: false, firstVisit: '2026-12-24', visits: 1 });
const OLD = [{ id: 'madison', image: '/old.png', place: 'Madison', x: 0.2, y: 0.3, tilt: 4 }];

let server: FakeServer;
let storage: Map<string, string>;

/** Opens the app afresh, as after a reload: only localStorage and the server remember anything. */
async function open() {
  vi.resetModules();
  const passport = await import('./passport');
  let copy = null as unknown as import('./passport').PassportCopy;
  const look = () => (copy = JSON.parse(storage.get('idig:passport:v2') ?? 'null'));
  return { ...passport, copy: () => (look(), copy) };
}

beforeEach(() => {
  server = new FakeServer();
  storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal('fetch', server.fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('the passport in the browser', () => {
  it('asks once, quietly, when there is no passport, and makes none', async () => {
    const app = await open();
    await app.refreshPassport();
    expect(server.calls).toEqual(['GET /api/player']);
    expect(server.passport).toBeNull();
  });

  it('brings the old passport over once, keeps where the sticker was, and leaves the old copy alone', async () => {
    storage.set('idig:passport:v1', JSON.stringify([...OLD, { id: 'unknown', image: '', place: '', x: 0, y: 0, tilt: 0 }, 'junk']));
    const before = storage.get('idig:passport:v1');
    const app = await open();
    await app.refreshPassport();
    expect(app.copy()).toMatchObject({ stickers: [{ id: 'madison', x: 0.2, y: 0.3, image: '/stickers/madison.png' }], unsent: [], lost: false });
    expect(storage.get('idig:passport:v1')).toBe(before);

    const again = await open();
    await again.refreshPassport();
    expect(server.calls.filter((call) => call.startsWith('POST'))).toHaveLength(1);
    expect(again.copy().stickers).toHaveLength(1);
  });

  it('collects and moves stickers with no connection, and catches up later', async () => {
    server.online = false;
    const offline = await open();
    offline.collectSticker(MADISON);
    offline.collectSticker(MADISON);
    offline.moveSticker('madison', 0.1, 9);
    await offline.refreshPassport();
    expect(offline.copy()).toMatchObject({ stickers: [{ id: 'madison', x: 0.1, y: 0.84 }], unsent: ['madison'], moved: ['madison'] });

    server.online = true;
    const later = await open();
    await later.refreshPassport();
    expect(server.passport!.stickers).toMatchObject([{ id: 'madison', x: 0.1, y: 0.84 }]);
    expect(later.copy()).toMatchObject({ unsent: [], moved: [], lost: false, stampCount: 0 });
  });

  it('sends a move once the arrow keys have stopped', async () => {
    server.create([MADISON]);
    const app = await open();
    await app.refreshPassport();
    vi.useFakeTimers();
    for (const x of [0.5, 0.52, 0.54]) app.moveSticker('madison', x, 0.5);
    await vi.advanceTimersByTimeAsync(700);
    vi.useRealTimers();
    expect(server.calls.filter((call) => call.startsWith('PATCH'))).toEqual(['PATCH /api/passport/stickers/madison']);
    expect(server.passport!.stickers[0].x).toBe(0.54);
  });

  it('keeps a sticker peeled while an older answer was on its way', async () => {
    server.create([MADISON]);
    const app = await open();
    await app.refreshPassport();
    server.onTheWay = () => {
      server.create([MADISON, DAILY]);
      app.keepSticker(DAILY);
    };
    await app.refreshPassport();
    expect(app.copy()).toMatchObject({ lost: false, stickers: [{ id: 'madison' }, { id: DAILY.id }] });
  });

  it('keeps showing a passport the server no longer has, until told to start again', async () => {
    server.create([MADISON, DAILY], [stamp('gn:1')]);
    const app = await open();
    await app.refreshPassport();
    server.passport = null;
    await app.refreshPassport();
    expect(app.copy()).toMatchObject({ lost: true, player: null, stickers: [{ id: 'madison' }, { id: DAILY.id }], stampCount: 1 });
    expect(server.passport).toBeNull();

    // A new dig makes a new, empty passport. The old one still isn't dropped, or quietly sent back.
    server.create([], [stamp('gn:2')]);
    await app.refreshPassport();
    expect(app.copy()).toMatchObject({ lost: true, stampCount: 2 });
    expect(app.copy().stickers).toHaveLength(2);
    expect(server.passport!.stickers).toHaveLength(0);

    app.startNewPassport();
    await app.refreshPassport();
    expect(app.copy()).toMatchObject({ lost: false, stickers: [], stamps: [{ placeId: 'gn:2' }] });
  });

  it('sends a permanent sticker again if the server missed it', async () => {
    server.create([MADISON]);
    const app = await open();
    await app.refreshPassport();
    server.create([]);
    await app.refreshPassport();
    await app.refreshPassport();
    expect(server.passport!.stickers).toHaveLength(1);
    expect(app.copy()).toMatchObject({ lost: false, unsent: [] });
  });

  it('keeps a sticker the server does not know yet, and sends it again later', async () => {
    server.known = [];
    const app = await open();
    app.collectSticker(MADISON);
    await app.refreshPassport();
    await app.refreshPassport();
    expect(app.copy()).toMatchObject({ lost: false, stickers: [{ id: 'madison' }], unsent: ['madison'] });
    expect(server.passport!.stickers).toHaveLength(0);

    server.known = ['madison'];
    const later = await open();
    await later.refreshPassport();
    expect(server.passport!.stickers).toHaveLength(1);
    expect(later.copy()).toMatchObject({ lost: false, stickers: [{ id: 'madison' }], unsent: [] });
  });

  it('forgets everything once deleted, and does not bring the old passport back', async () => {
    storage.set('idig:passport:v1', JSON.stringify(OLD));
    const app = await open();
    await app.refreshPassport();
    server.online = false;
    expect(await app.deletePassport()).toBe(false);
    expect(app.copy().stickers).toHaveLength(1);

    server.online = true;
    expect(await app.deletePassport()).toBe(true);
    expect(app.copy()).toMatchObject({ player: null, stickers: [], stamps: [] });
    const reopened = await open();
    await reopened.refreshPassport();
    expect(reopened.copy().stickers).toEqual([]);
    expect(server.passport).toBeNull();
  });

  it('survives blocked or broken storage', async () => {
    storage.set('idig:passport:v2', '{"stickers":[{"id":3}],"stamps":"no","unsent":[1],"moved":null}');
    const app = await open();
    await app.refreshPassport();
    app.collectSticker(MADISON);
    expect(app.copy()).toMatchObject({ stickers: [{ id: 'madison' }], stamps: [], unsent: ['madison'], moved: [] });
    server.passport = null;
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    vi.resetModules();
    const blocked = await import('./passport');
    blocked.collectSticker(MADISON);
    await blocked.refreshPassport();
    expect(server.passport!.stickers).toHaveLength(1);
  });
});
