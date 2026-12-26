import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** One browser's cookie and the server behind it: a request that arrives without a cookie makes a player. */
class World {
  cookie: number | null = null;
  players = 0;
  sent: string[] = [];
  /** How many were on their way at once, at most. */
  together = 0;
  private busy = 0;
  /** What happens to the next requests, in order. Those after that are answered. */
  next: ('fail' | 'hang' | 'refuse')[] = [];

  fetch = async (path: string, init: { method: string; signal: AbortSignal }): Promise<Response> => {
    this.sent.push(`${init.method} ${path}`);
    const fate = this.next.shift();
    const cookie = this.cookie;
    this.together = Math.max(this.together, ++this.busy);
    try {
      if (fate === 'hang') await new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (fate === 'fail') throw new TypeError('offline');
      if (fate === 'refuse') return Response.json({ error: 'rate_limited' }, { status: 429 });
      const player = cookie ?? (init.method === 'POST' ? ++this.players : null);
      if (player === null) return Response.json({ error: 'no_player' }, { status: 401 });
      this.cookie = init.method === 'DELETE' ? null : player;
      return Response.json({ player });
    } finally {
      this.busy--;
    }
  };
}

/** The browser's locks, shared by every tab. */
function sharedLocks() {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request: (_name: string, _options: unknown, work: () => Promise<unknown>) => {
      const mine = last.then(work);
      last = mine.catch(() => undefined);
      return mine;
    },
  };
}

let world: World;
/** Each tab has its own copy of the page's code. */
async function tab() {
  vi.resetModules();
  return (await import('./api')).api;
}
const dig = (api: Awaited<ReturnType<typeof tab>>, timeoutMs?: number) => api.post<{ player: number }>('/api/digs', { origin: {} }, timeoutMs);
const bring = (api: Awaited<ReturnType<typeof tab>>, timeoutMs?: number) => api.post<{ player: number }>('/api/passport/import', {}, timeoutMs);

beforeEach(() => {
  world = new World();
  vi.stubGlobal('fetch', world.fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe.each([
  ['with locks', () => ({ locks: sharedLocks() })],
  ['without locks', () => ({})],
])('first requests, %s', (_name, navigator) => {
  beforeEach(() => void vi.stubGlobal('navigator', navigator()));

  it('make one player when two are fired together', async () => {
    const api = await tab();
    const [a, b] = await Promise.all([bring(api), dig(api)]);
    expect([a, b]).toEqual([{ ok: true, data: { player: 1 } }, { ok: true, data: { player: 1 } }]);
    expect(world).toMatchObject({ players: 1, together: 1, sent: ['POST /api/passport/import', 'POST /api/digs'] });
  });

  it.each(['fail', 'refuse'] as const)('still make one player when the first of three does not succeed (%s)', async (fate) => {
    world.next = [fate];
    const api = await tab();
    const [a, b, c] = await Promise.all([bring(api), dig(api), dig(api)]);
    expect(a.ok).toBe(false);
    expect([b, c]).toEqual([{ ok: true, data: { player: 1 } }, { ok: true, data: { player: 1 } }]);
    expect(world).toMatchObject({ players: 1, together: 1 });
    expect(world.sent).toHaveLength(3);
  });

  it('are held up by a stuck one no longer than its own timeout', async () => {
    world.next = ['hang'];
    const api = await tab();
    const began = Date.now();
    const [a, b] = await Promise.all([bring(api, 60), dig(api)]);
    expect(a).toEqual({ ok: false, status: 0, error: 'unavailable' });
    expect(b.ok).toBe(true);
    expect(Date.now() - began).toBeLessThan(1000);
    expect(world.players).toBe(1);
  });

  it('stop taking turns once there is a player, and start again after it is deleted', async () => {
    const api = await tab();
    await dig(api);
    await Promise.all([dig(api), dig(api), bring(api)]);
    expect(world).toMatchObject({ players: 1, together: 3 });

    await api.delete('/api/player', { confirm: true });
    world.together = 0;
    await Promise.all([dig(api), bring(api)]);
    expect(world).toMatchObject({ players: 2, together: 1 });
  });

  it('never keep any other request waiting', async () => {
    world.next = ['hang'];
    const api = await tab();
    const stuck = dig(api, 200);
    await vi.waitFor(() => expect(world.sent).toHaveLength(1));
    expect(await api.get('/api/daily/me')).toMatchObject({ status: 401 });
    expect(world.sent).toEqual(['POST /api/digs', 'GET /api/daily/me']);
    await stuck;
  });
});

describe('two tabs', () => {
  it('share one player', async () => {
    vi.stubGlobal('navigator', { locks: sharedLocks() });
    const [one, two] = [await tab(), await tab()];
    await Promise.all([dig(one), dig(two), bring(two)]);
    expect(world).toMatchObject({ players: 1, together: 1 });
  });

  it('do not wait for ever for one that has been put to sleep', async () => {
    const waits: AbortSignal[] = [];
    vi.stubGlobal('navigator', {
      locks: {
        request: async (_name: string, options: { signal: AbortSignal }) => {
          waits.push(options.signal);
          throw new DOMException('Waited too long', 'AbortError');
        },
      },
    });
    const api = await tab();
    expect(await dig(api)).toMatchObject({ ok: true });
    expect(world.sent).toHaveLength(1);
    expect(waits[0]).toBeInstanceOf(AbortSignal);
  });
});
