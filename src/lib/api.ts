/**
 * Calls to our own /api. Nothing here throws: an answer is either data or the
 * reason there is none, so every caller has to decide what to show instead.
 */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string; retryAfterMs?: number };

const TIMEOUT_MS = 8000;

async function call<T>(method: string, path: string, body?: unknown, timeoutMs = TIMEOUT_MS): Promise<ApiResult<T>> {
  try {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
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

export const api = {
  get: <T>(path: string, timeoutMs?: number) => call<T>('GET', path, undefined, timeoutMs),
  post: <T>(path: string, body: unknown = {}, timeoutMs?: number) => call<T>('POST', path, body, timeoutMs),
  patch: <T>(path: string, body: unknown, timeoutMs?: number) => call<T>('PATCH', path, body, timeoutMs),
  delete: <T>(path: string, body: unknown = {}, timeoutMs?: number) => call<T>('DELETE', path, body, timeoutMs),
};
