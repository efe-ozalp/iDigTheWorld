import { HttpError } from './http.js';
import { limits, overLimit } from './limits.js';
import { log } from './log.js';
import type { Ctx } from './modules.js';

/** Wrong tokens one network may send in an hour. */
const TRIES = 10;
const HOUR = 3600;
/** Shorter tokens are refused outside development, because they could be guessed. */
const MIN_LENGTH = 32;

/** Compares two texts without giving away, by how long it takes, where they first differ. */
async function sameText(a: string, b: string): Promise<boolean> {
  const digest = (text: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const [left, right] = await Promise.all([digest(a), digest(b)]);
  return crypto.subtle.timingSafeEqual(left, right);
}

/**
 * Call this first in every /api/admin route:
 *
 *   await requireAdmin(request, ctx);
 *
 * It throws unless the request carries `Authorization: Bearer <ADMIN_TOKEN>`:
 * 401 for a wrong or missing token, 429 after ten wrong ones from one network
 * in an hour, 503 when no token has been set up. Right tokens are not counted.
 */
export async function requireAdmin(request: Request, ctx: Ctx): Promise<void> {
  const expected = ctx.env.ADMIN_TOKEN?.trim();
  if (!expected || (ctx.env.ENVIRONMENT !== 'development' && expected.length < MIN_LENGTH)) {
    log.error(expected ? 'config.too_short' : 'config.missing', { setting: 'ADMIN_TOKEN' });
    throw new HttpError(503, 'unavailable');
  }

  const who = await limits.network(request, ctx);
  if (await overLimit('admin', who, TRIES, HOUR, ctx)) throw new HttpError(429, 'rate_limited', { retryAfter: HOUR });

  const given = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1] ?? '';
  if (await sameText(given, expected)) return;

  log.warn('admin.refused');
  await limits.take('admin', who, TRIES, HOUR, ctx);
  throw new HttpError(401, 'not_admin');
}
