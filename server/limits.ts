import { dayOf } from './http.js';
import type { LimitModule } from './modules.js';
import { hmac, secret } from './secrets.js';

/**
 * Counting how often something happens, in the game database.
 *
 * FOUNDATION VERSION: correct but plain. The platform agent owns this file.
 */
export const limits: LimitModule = {
  async take(name, who, max, windowSeconds, ctx) {
    const now = ctx.now().getTime();
    const window = Math.floor(now / (windowSeconds * 1000));
    const row = await ctx.env.GAME.prepare(
      `INSERT INTO counters (key, count, expires_at) VALUES (?1, 1, ?2)
       ON CONFLICT (key) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
      .bind(`${name}:${who}:${window}`, (window + 1) * windowSeconds * 1000)
      .first<{ count: number }>();
    return row!.count <= max;
  },

  async network(request, ctx) {
    const address = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    // An IPv6 household or school holds a whole /64, so that is what counts as one network.
    const network = address.includes(':') ? address.split(':').slice(0, 4).join(':') : address;
    const hash = await hmac(secret(ctx.env, 'NETWORK_SALT'), `${dayOf(ctx.now())}|${network}`);
    return Array.from(hash.slice(0, 12), (byte) => byte.toString(16).padStart(2, '0')).join('');
  },
};
