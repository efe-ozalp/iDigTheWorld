import { errorResponse, HttpError } from '../server/http.js';
import { floodCheck } from '../server/limits.js';
import { log } from '../server/log.js';
import type { Ctx, Route } from '../server/modules.js';
import { countError } from '../server/ops.js';
import type { Env } from './env.js';
import { apiHeaders } from './headers.js';

/** Requests carry small JSON bodies; anything bigger is refused. */
const MAX_BODY_BYTES = 16 * 1024;

interface Compiled extends Route {
  pattern: RegExp;
  names: string[];
}

/** Turns "/api/digs/:digId/surface" into a pattern. A parameter never spans a slash or a dot. */
function compile(route: Route): Compiled {
  const names: string[] = [];
  const source = route.path
    .split(/(:\w+)/)
    .map((part) => {
      if (!part.startsWith(':')) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      names.push(part.slice(1));
      return '([^/.]+)';
    })
    .join('');
  return { ...route, names, pattern: new RegExp(`^${source}/?$`) };
}

/** Refuses anything that could be another site acting for the player. */
function checkOrigin(request: Request, url: URL): void {
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) throw new HttpError(403, 'bad_origin');
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site') throw new HttpError(403, 'bad_origin');
}

/** Reads the body once, within the limit, and hands the route a fresh request holding it. */
async function limitBody(request: Request): Promise<Request> {
  if (!request.body) return request;
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY_BYTES) throw new HttpError(400, 'bad_request');
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    throw new HttpError(400, 'bad_request');
  }
  const reader = (request.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new HttpError(400, 'bad_request');
    }
    chunks.push(value);
  }
  return new Request(request.url, { method: request.method, headers: request.headers, body: new Blob(chunks) });
}

/**
 * Adds the headers every answer has, unless the route set its own. An answer
 * that says nothing about caching is private, and one that sets a cookie always is.
 */
function finish(response: Response, environment: string): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(apiHeaders(environment))) if (!headers.has(name)) headers.set(name, value);
  if (!headers.has('Cache-Control') || headers.has('Set-Cookie')) headers.set('Cache-Control', 'private, no-store');
  return new Response(response.body, { status: response.status, headers });
}

export function createRouter(routes: readonly Route[]) {
  const table = routes.map(compile);

  return async function handle(request: Request, env: Env, exec: Pick<ExecutionContext, 'waitUntil'>): Promise<Response> {
    const url = new URL(request.url);
    // A HEAD request is answered by the GET handler, minus the body.
    const method = request.method === 'HEAD' ? 'GET' : request.method;
    const matches = table.filter((route) => route.pattern.test(url.pathname));
    const route = matches.find((candidate) => candidate.method === method);
    const ctx: Ctx = { env, params: {}, waitUntil: (work) => exec.waitUntil(work), now: () => new Date() };

    let response: Response;
    try {
      if (matches.length === 0) throw new HttpError(404, 'not_found');
      if (!route) throw new HttpError(405, 'bad_request');
      if (method !== 'GET') checkOrigin(request, url);
      if (await floodCheck(request, ctx)) throw new HttpError(429, 'rate_limited', { retryAfter: 10 });

      const values = route.pattern.exec(url.pathname)!.slice(1);
      try {
        ctx.params = Object.fromEntries(route.names.map((name, i) => [name, decodeURIComponent(values[i])]));
      } catch {
        throw new HttpError(400, 'bad_request');
      }
      response = await route.handler(method === 'GET' ? request : await limitBody(request), ctx);
    } catch (error) {
      const known = error instanceof HttpError ? error : null;
      if (!known || known.status >= 500) {
        // The route's pattern, never the address itself: that can hold coordinates or ids.
        const where = route?.path ?? 'unknown';
        const code = known?.code ?? 'crash';
        log[known ? 'warn' : 'error']('api.failed', { method, route: where, code, error });
        ctx.waitUntil(countError(where, code, ctx));
      }
      response = errorResponse(error);
    }
    response = finish(response, env.ENVIRONMENT);
    return request.method === 'HEAD' ? new Response(null, response) : response;
  };
}
