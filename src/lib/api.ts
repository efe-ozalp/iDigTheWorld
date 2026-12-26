/**
 * Calls to our own /api. Nothing here throws: an answer is either data or the
 * reason there is none, so every caller has to decide what to show instead.
 */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string; retryAfterMs?: number };

const TIMEOUT_MS = 8000;

/* ---------- One player, however many first requests ---------- */

/**
 * The server makes a player for the first of these that arrives without a
 * cookie. Two sent together would make two, and the browser keeps only one
 * cookie, so whatever the other one had done would be lost.
 */
const MAKES_A_PLAYER = new Set([
  'POST /api/digs',
  'POST /api/daily/hints',
  'POST /api/passport/import',
  'POST /api/passport/collectibles',
  'POST /api/player/link',
]);

/** Whether this browser has its cookie. The page can't see it, so this goes by what the server has answered. */
let hasPlayer = false;

function learn(request: string, status: number): void {
  if (status === 401 || request === 'DELETE /api/player') hasPlayer = false;
  else if (status < 300 && (MAKES_A_PLAYER.has(request) || request === 'GET /api/passport')) hasPlayer = true;
}

/** How long to wait for another tab. Its request gives up sooner than this, unless the browser has put the whole tab to sleep. */
const OTHER_TAB_MS = 10_000;
let lastTurn: Promise<unknown> = Promise.resolve();

/** Runs these one at a time: in this tab always, and across tabs where the browser has locks. */
function inTurn(work: () => Promise<void>): Promise<void> {
  const turn = lastTurn.then(async () => {
    // Another tab may be making the player this very moment. No locks on an old browser, or a page without https.
    if (typeof navigator === 'undefined' || !navigator.locks) return work();
    let begun = false;
    try {
      await navigator.locks.request('idig:first-request', { signal: AbortSignal.timeout(OTHER_TAB_MS) }, () => {
        begun = true;
        return work();
      });
    } catch {
      if (!begun) await work();
    }
  });
  lastTurn = turn;
  return turn;
}

/* ---------- Asking ---------- */

async function send<T>(method: string, path: string, body: unknown, timeoutMs: number): Promise<ApiResult<T>> {
  try {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    learn(`${method} ${path.split('?')[0]}`, response.status);
    const text = await response.text();
    const data: unknown = text ? JSON.parse(text) : null;
    if (response.ok) return { ok: true, data: data as T };
    const retryAfter = Number(response.headers.get('Retry-After'));
    return {
      ok: false,
      status: response.status,
      error: (data as { error?: string } | null)?.error ?? 'unavailable',
      ...(retryAfter > 0 ? { retryAfterMs: retryAfter * 1000 } : {}),
    };
  } catch {
    // No connection, too slow, or an answer that is not ours.
    return { ok: false, status: 0, error: 'unavailable' };
  }
}

/** `timeoutMs` counts from when the request is sent, not from when it starts waiting for its turn. */
async function call<T>(method: string, path: string, body?: unknown, timeoutMs = TIMEOUT_MS): Promise<ApiResult<T>> {
  const go = () => send<T>(method, path, body, timeoutMs);
  if (hasPlayer || !MAKES_A_PLAYER.has(`${method} ${path}`)) return go();
  let answer: ApiResult<T> | undefined;
  await inTurn(async () => {
    // Once one has succeeded, those still waiting can all go together.
    if (!hasPlayer) answer = await go();
  });
  return answer ?? go();
}

export const api = {
  get: <T>(path: string, timeoutMs?: number) => call<T>('GET', path, undefined, timeoutMs),
  post: <T>(path: string, body: unknown = {}, timeoutMs?: number) => call<T>('POST', path, body, timeoutMs),
  patch: <T>(path: string, body: unknown, timeoutMs?: number) => call<T>('PATCH', path, body, timeoutMs),
  delete: <T>(path: string, body: unknown = {}, timeoutMs?: number) => call<T>('DELETE', path, body, timeoutMs),
};
