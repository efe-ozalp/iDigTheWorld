import type { PassportSticker } from '../shared/contracts.js';
import { dayOf } from './http.js';
import type { PlayerModule } from './modules.js';
import { hmac, randomId, secret } from './secrets.js';

/**
 * Anonymous players. A random token in an HttpOnly cookie names the device;
 * only a hash of it is stored.
 *
 * FOUNDATION VERSION: enough for the other modules to work against. The
 * passport agent owns this file and completes it.
 */

const COOKIE = 'idig_player';
/** 400 days, the longest browsers allow. */
const COOKIE_SECONDS = 34_560_000;

const cookieToken = (request: Request): string | null =>
  new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`).exec(request.headers.get('Cookie') ?? '')?.[1] ?? null;

export const players: PlayerModule = {
  async current(request, ctx) {
    const token = cookieToken(request);
    if (!token) return null;
    const hash = await hmac(secret(ctx.env, 'COOKIE_SECRET'), token);
    const row = await ctx.env.GAME.prepare('SELECT player_id FROM devices WHERE token_hash = ?')
      .bind(hash)
      .first<{ player_id: number }>();
    return row ? { playerId: row.player_id } : null;
  },

  async ensure(request, ctx) {
    const existing = await players.current(request, ctx);
    if (existing) return existing;

    const token = randomId(32);
    const hash = await hmac(secret(ctx.env, 'COOKIE_SECRET'), token);
    const day = dayOf(ctx.now());
    const row = await ctx.env.GAME.prepare('INSERT INTO players (created_day, seen_day) VALUES (?1, ?1) RETURNING player_id')
      .bind(day)
      .first<{ player_id: number }>();
    await ctx.env.GAME.prepare('INSERT INTO devices (token_hash, player_id, created_day) VALUES (?, ?, ?)')
      .bind(hash, row!.player_id, day)
      .run();
    return {
      playerId: row!.player_id,
      setCookie: `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${COOKIE_SECONDS}`,
    };
  },

  async addStamp(playerId, place, day, ctx) {
    const row = await ctx.env.GAME.prepare(
      `INSERT INTO stamps (player_id, place_id, first_day) VALUES (?1, ?2, ?3)
       ON CONFLICT (player_id, place_id) DO UPDATE SET visits = visits + 1
       RETURNING first_day, visits`,
    )
      .bind(playerId, place.placeId ?? 'unknown', day)
      .first<{ first_day: string; visits: number }>();
    return {
      isNew: row!.visits === 1,
      stamp: {
        placeId: place.placeId ?? 'unknown',
        name: place.name,
        country: place.country,
        isOcean: place.isOcean,
        firstVisit: row!.first_day,
        visits: row!.visits,
      },
    };
  },

  async addDailySticker(playerId, { day, place, image, foundAt }, ctx) {
    const id = `daily:${day}`;
    await ctx.env.GAME.prepare(
      `INSERT INTO stickers (player_id, sticker_id, place, image, found_at, x, y, tilt)
       VALUES (?, ?, ?, ?, ?, 0.75, 0.5, -6) ON CONFLICT DO NOTHING`,
    )
      .bind(playerId, id, place, image, foundAt.getTime())
      .run();
    const row = await ctx.env.GAME.prepare(
      'SELECT place, image, found_at, x, y, tilt FROM stickers WHERE player_id = ? AND sticker_id = ?',
    )
      .bind(playerId, id)
      .first<{ place: string; image: string; found_at: number; x: number; y: number; tilt: number }>();
    const sticker: PassportSticker = {
      id,
      kind: 'daily',
      day,
      place: row!.place,
      image: row!.image,
      x: row!.x,
      y: row!.y,
      tilt: row!.tilt,
      foundAt: new Date(row!.found_at).toISOString(),
    };
    return sticker;
  },
};
