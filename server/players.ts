import { limits as config } from '../config/limits.js';
import type { PassportSticker } from '../shared/contracts.js';
import { COLLECTIBLES, isCollectible, restingSpot } from '../shared/passport.js';
import type { LatLon, Place } from '../shared/types.js';
import { dayOf, HttpError } from './http.js';
import { limits } from './limits.js';
import type { Ctx, PlayerModule } from './modules.js';
import { disputedAt } from './places/naming.js';
import { hmac, randomId, secret } from './secrets.js';

/**
 * Anonymous players. A random token in an HttpOnly cookie names the device;
 * only a hash of it is stored. Several devices can belong to one player.
 */

const COOKIE = 'idig_player';
/** 400 days, the longest browsers allow. Sent again on each day the player comes back, so it never runs out on them. */
const COOKIE_SECONDS = 34_560_000;
const DAY_SECONDS = 86_400;

const cookieToken = (request: Request): string | null =>
  new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{43})(?:;|$)`).exec(request.headers.get('Cookie') ?? '')?.[1] ?? null;

function cookie(request: Request, ctx: Ctx, token: string, seconds: number): string {
  // Safari refuses Secure cookies on http://localhost, so a developer's own machine goes without.
  const local = ctx.env.ENVIRONMENT === 'development' && new URL(request.url).protocol === 'http:';
  return `${COOKIE}=${token}; HttpOnly;${local ? '' : ' Secure;'} SameSite=Lax; Path=/; Max-Age=${seconds}`;
}

/** Whose visa a place gets: its country's, or the sea's. */
function visaFor(place: Place, at: LatLon): { id: string; name: string } {
  if (!place.isOcean && place.country) return { id: `country:${place.country}`, name: place.country };
  // Land that more than one country claims goes by the name of the whole area, not of the village.
  const area = place.isOcean ? null : disputedAt(at);
  return { id: area?.placeId ?? place.placeId ?? 'unknown', name: area?.name ?? place.name };
}

/** Tells the browser to forget its token. */
export const clearCookie = (request: Request, ctx: Ctx): string => cookie(request, ctx, '', 0);

const hashOf = (token: string, ctx: Ctx) => hmac(secret(ctx.env, 'COOKIE_SECRET'), token);

/** A new device's token: the hash to store and the cookie to send. */
export async function newToken(request: Request, ctx: Ctx): Promise<{ hash: Uint8Array; setCookie: string }> {
  const token = randomId(32);
  return { hash: await hashOf(token, ctx), setCookie: cookie(request, ctx, token, COOKIE_SECONDS) };
}

/**
 * A 16-digit number picked at random. Numbers in order would be handed out
 * again after the newest player is deleted, and a request still on its way
 * could then write into a stranger's passport.
 */
function newPlayerId(): number {
  const [high, low] = crypto.getRandomValues(new Uint32Array(2));
  return 2 ** 52 + (high % 2 ** 20) * 2 ** 32 + low;
}

/** Who is asking, with their cookie renewed. Notes the day they were last seen, at most once a day. */
export async function identify(
  request: Request,
  ctx: Ctx,
): Promise<{ playerId: number; setCookie: string; firstToday: boolean } | null> {
  const token = cookieToken(request);
  if (!token) return null;
  const row = await ctx.env.GAME.prepare(
    `SELECT p.player_id, p.seen_day FROM devices d JOIN players p ON p.player_id = d.player_id WHERE d.token_hash = ?1`,
  )
    .bind(await hashOf(token, ctx))
    .first<{ player_id: number; seen_day: string }>();
  if (!row) return null;

  const today = dayOf(ctx.now());
  const firstToday = row.seen_day < today;
  if (firstToday) {
    await ctx.env.GAME.prepare('UPDATE players SET seen_day = ?2 WHERE player_id = ?1 AND seen_day < ?2')
      .bind(row.player_id, today)
      .run();
  }
  return { playerId: row.player_id, setCookie: cookie(request, ctx, token, COOKIE_SECONDS), firstToday };
}

export interface StickerRow {
  sticker_id: string;
  place: string;
  image: string;
  found_at: number;
  x: number;
  y: number;
  tilt: number;
}

/** A stored sticker as the browser sees it. */
export function toSticker(row: StickerRow): PassportSticker {
  const { x, y, tilt } = row;
  const place = { id: row.sticker_id, x, y, tilt, foundAt: new Date(row.found_at).toISOString() };
  // The picture and name of a permanent sticker come from the code, so an old row can never point at a moved file.
  if (isCollectible(row.sticker_id)) return { ...place, ...COLLECTIBLES[row.sticker_id], kind: 'collectible' };
  return { ...place, place: row.place, image: row.image, kind: 'daily', day: row.sticker_id.replace(/^daily:/, '') };
}

/** Puts a sticker in a passport. One that is already there is left exactly as it is. */
export async function addSticker(
  playerId: number,
  sticker: { id: string; place: string; image: string; foundAt: Date; at?: { x: number; y: number; tilt: number } },
  ctx: Ctx,
): Promise<PassportSticker> {
  const db = ctx.env.GAME;
  const held = await db
    .prepare('SELECT COUNT(*) AS n FROM stickers WHERE player_id = ?1')
    .bind(playerId)
    .first<{ n: number }>();
  const { x, y, tilt } = sticker.at ?? restingSpot(held?.n ?? 0);
  const [, stored] = await db.batch<StickerRow>([
    db
      .prepare(
        `INSERT INTO stickers (player_id, sticker_id, place, image, found_at, x, y, tilt)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) ON CONFLICT DO NOTHING`,
      )
      .bind(playerId, sticker.id, sticker.place, sticker.image, sticker.foundAt.getTime(), x, y, tilt),
    db.prepare('SELECT * FROM stickers WHERE player_id = ?1 AND sticker_id = ?2').bind(playerId, sticker.id),
  ]);
  return toSticker(stored.results[0]);
}

export const players: PlayerModule = {
  async current(request, ctx) {
    const device = await identify(request, ctx);
    return device && { playerId: device.playerId };
  },

  async ensure(request, ctx) {
    const device = await identify(request, ctx);
    if (device) return device.firstToday ? { playerId: device.playerId, setCookie: device.setCookie } : { playerId: device.playerId };

    const network = await limits.network(request, ctx);
    if (!(await limits.take('new-players', network, config.newPlayersPerDayPerNetwork, DAY_SECONDS, ctx))) {
      throw new HttpError(429, 'rate_limited', { retryAfter: 3600 });
    }
    const { hash, setCookie } = await newToken(request, ctx);
    const playerId = newPlayerId();
    const day = dayOf(ctx.now());
    // Both rows or neither. Two first requests at once would make two players, so the browser sends them one at a time (src/lib/api.ts).
    await ctx.env.GAME.batch([
      ctx.env.GAME.prepare('INSERT INTO players (player_id, created_day, seen_day) VALUES (?1, ?2, ?2)').bind(playerId, day),
      ctx.env.GAME.prepare('INSERT INTO devices (token_hash, player_id, created_day) VALUES (?1, ?2, ?3)').bind(hash, playerId, day),
    ]);
    return { playerId, setCookie };
  },

  async addStamp(playerId, place, day, ctx, at = place) {
    const { id, name } = visaFor(place, at);
    const row = await ctx.env.GAME.prepare(
      `INSERT INTO stamps (player_id, stamp_id, name, is_ocean, first_day) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (player_id, stamp_id) DO UPDATE SET visits = visits + 1
       RETURNING first_day, visits`,
    )
      .bind(playerId, id, name, place.isOcean ? 1 : 0, day)
      .first<{ first_day: string; visits: number }>();
    return {
      isNew: row!.visits === 1,
      stamp: { id, name, isOcean: place.isOcean, firstVisit: row!.first_day, visits: row!.visits },
    };
  },

  addDailySticker: (playerId, { day, place, image, foundAt }, ctx) =>
    addSticker(playerId, { id: `daily:${day}`, place, image, foundAt }, ctx),
};
