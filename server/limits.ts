import { dayOf } from './http.js';
import type { Ctx, LimitModule } from './modules.js';
import { hmac, secret } from './secrets.js';

/** Which stretch of time a moment falls in, and the key its count is stored under. */
function windowOf(name: string, who: string, windowSeconds: number, ctx: Ctx) {
  const length = windowSeconds * 1000;
  const index = Math.floor(ctx.now().getTime() / length);
  return { key: `${name}:${who}:${index}`, endsAt: (index + 1) * length };
}

/**
 * Counting how often something happens, in the game database, where every
 * Cloudflare location shares one count.
 */
export const limits: LimitModule = {
  async take(name, who, max, windowSeconds, ctx) {
    const { key, endsAt } = windowOf(name, who, windowSeconds, ctx);
    const row = await ctx.env.GAME.prepare(
      `INSERT INTO counters (key, count, expires_at) VALUES (?1, 1, ?2)
       ON CONFLICT (key) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
      .bind(key, endsAt)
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

/** Whether a limit is already used up, without counting another use. */
export async function overLimit(name: string, who: string, max: number, windowSeconds: number, ctx: Ctx): Promise<boolean> {
  const row = await ctx.env.GAME.prepare('SELECT count FROM counters WHERE key = ?1')
    .bind(windowOf(name, who, windowSeconds, ctx).key)
    .first<{ count: number }>();
  return (row?.count ?? 0) >= max;
}
