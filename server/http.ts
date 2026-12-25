import type { LatLon } from '../shared/types.js';

/** The codes the browser can act on. See docs/CONTRACTS.md, section 1. */
export type ErrorCode =
  | 'bad_request'
  | 'no_player'
  | 'not_admin'
  | 'bad_origin'
  | 'not_found'
  | 'too_soon'
  | 'wrong_state'
  | 'not_offered'
  | 'rate_limited'
  | 'upstream'
  | 'busy'
  | 'unavailable';

const MESSAGES: Record<ErrorCode, string> = {
  bad_request: 'That request could not be read.',
  no_player: 'You need a passport for that. Dig a hole first!',
  not_admin: 'That page is for the expedition staff.',
  bad_origin: 'That request came from another site.',
  not_found: 'There is nothing here.',
  too_soon: 'Still digging. Try again in a moment.',
  wrong_state: 'That cannot be done right now.',
  not_offered: 'That is not on offer here.',
  rate_limited: 'You have dug a lot of holes. Try again in a little while.',
  upstream: 'One of our sources did not answer.',
  busy: 'Somebody else is working on that. Try again in a moment.',
  unavailable: 'Something went wrong on our side.',
};

/** Throw this anywhere in a handler; the router turns it into the answer. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly retryAfter?: number;

  constructor(status: number, code: ErrorCode, options: { message?: string; retryAfter?: number } = {}) {
    super(options.message ?? MESSAGES[code]);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.retryAfter = options.retryAfter ?? (status === 429 ? 60 : undefined);
  }
}

const JSON_TYPE = 'application/json; charset=utf-8';

/** An answer about, or depending on, the player. Never cached. */
export function privateJson(body: unknown, init: { status?: number; setCookie?: string } = {}): Response {
  const headers = new Headers({ 'Content-Type': JSON_TYPE, 'Cache-Control': 'private, no-store' });
  if (init.setCookie) headers.append('Set-Cookie', init.setCookie);
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

/** An answer that is the same for everyone. */
export function publicJson(body: unknown, maxAgeSeconds: number): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': JSON_TYPE, 'Cache-Control': `public, max-age=${maxAgeSeconds}` },
  });
}

export function noContent(setCookie?: string): Response {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  if (setCookie) headers.append('Set-Cookie', setCookie);
  return new Response(null, { status: 204, headers });
}

/** Any failure as the agreed JSON. Unknown errors never show what went wrong. */
export function errorResponse(err: unknown): Response {
  const known = err instanceof HttpError ? err : new HttpError(500, 'unavailable');
  const headers = new Headers({ 'Content-Type': JSON_TYPE, 'Cache-Control': 'private, no-store' });
  if (known.retryAfter !== undefined) headers.set('Retry-After', String(known.retryAfter));
  return new Response(JSON.stringify({ error: known.code, message: known.message }), { status: known.status, headers });
}

/** The body as an object. An absent body reads as {}. */
export async function readObject(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text) return {};
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'bad_request');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new HttpError(400, 'bad_request');
  return body as Record<string, unknown>;
}

const round4 = (n: number) => Math.round(n * 10_000) / 10_000 || 0;

/** Checks a point from a body or a query string, and rounds it to 4 decimals. */
export function readPoint(lat: unknown, lon: unknown): LatLon {
  const read = (value: unknown, max: number) => {
    const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > max) throw new HttpError(400, 'bad_request');
    return round4(n);
  };
  return { lat: read(lat, 90), lon: read(lon, 180) };
}

/** The UTC date a moment falls on. */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/** The day `count` days after another. */
export const addDays = (day: string, count: number): string =>
  dayOf(new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000));
