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
 * The part of an address that stands for one household, school or office.
 * IPv4: the whole address. IPv6: the first 64 bits, because each network is
 * given at least that many addresses to itself.
 */
export function networkOf(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1];
  if (!address.includes(':')) return address;
  // "2001:db8::1" leaves out a run of zeros; put them back before taking the first four groups.
  const [head, tail] = address.toLowerCase().split('%')[0].split('::');
  const before = head ? head.split(':') : [];
  const after = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - before.length - after.length);
  const groups = [...before, ...Array<string>(zeros).fill('0'), ...after];
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':');
}

/**
 * Counting how often something happens, in the game database, where every
 * Cloudflare location shares one count. Floods are turned away before this, by
 * floodCheck below.
 */
export const limits: LimitModule = {
  async take(name, who, max, windowSeconds, ctx) {
    if (max < 1) return false;
    const { key, endsAt } = windowOf(name, who, windowSeconds, ctx);
    // Past the limit nothing is written, so hammering a limit doesn't cost us database writes.
    const row = await ctx.env.GAME.prepare(
      `INSERT INTO counters (key, count, expires_at) VALUES (?1, 1, ?2)
       ON CONFLICT (key) DO UPDATE SET count = count + 1 WHERE count < ?3
       RETURNING count`,
    )
      .bind(key, endsAt, max)
      .first<{ count: number }>();
    return row !== null;
  },

  async network(request, ctx) {
    const network = networkOf(request.headers.get('CF-Connecting-IP') ?? 'unknown');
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

/**
 * True when one network is sending far more than a full classroom would. This
 * is Cloudflare's own counter: instant, free and only roughly right, which is
 * all a flood needs. The threshold is in wrangler.jsonc, under "ratelimits".
 */
export async function floodCheck(request: Request, ctx: Ctx): Promise<boolean> {
  if (!ctx.env.FLOOD) return false;
  try {
    const { success } = await ctx.env.FLOOD.limit({ key: await limits.network(request, ctx) });
    return !success;
  } catch {
    // A missing secret or a hiccup here must not shut everyone out. Routes that need the secret will say so.
    return false;
  }
}
