import { limits as config } from '../../config/limits.js';
import { sticker as rules } from '../../config/sticker.js';
import type { DailyResult, Day, DigResponse, SurfaceResponse, SwimResponse } from '../../shared/contracts.js';
import { antipode, distanceKm } from '../../shared/geo.js';
import type { LatLon } from '../../shared/types.js';
import { addDays, dayOf, HttpError, readPoint } from '../http.js';
import { limits } from '../limits.js';
import type { Ctx } from '../modules.js';
import { places } from '../places.js';
import { players } from '../players.js';
import { randomId } from '../secrets.js';
import { artUrl } from './artwork.js';
import { readyPick } from './picks.js';

/** A dig that has not surfaced within this long is abandoned. */
const MAX_DIG_MS = 30 * 60_000;

/** A sticker that was found can still be peeled for this long after its day. */
const GRACE_DAYS = 2;

/** The days whose stickers can still be taken, today first. */
export const daysToPeel = (ctx: Ctx): Day[] => Array.from({ length: 1 + GRACE_DAYS }, (_, i) => addDays(dayOf(ctx.now()), -i));

/** Whether a sticker found on a day can still be taken. */
export const canStillPeel = (day: Day, ctx: Ctx): boolean =>
  ctx.now().getTime() < Date.parse(`${addDays(day, 1 + GRACE_DAYS)}T00:00:00Z`);

export interface DigRow {
  dig_id: string;
  player_id: number;
  day: Day;
  started_at: number;
  lat: number;
  lon: number;
  result: string | null;
  surface_answer: string | null;
  swim_answer: string | null;
}

/** The dig this player already started with a request, if the answer to it never arrived. */
async function repeatedDig(playerId: number, requestId: string, ctx: Ctx): Promise<DigResponse | null> {
  const dig = await ctx.env.GAME.prepare('SELECT dig_id, day, lat, lon FROM digs WHERE player_id = ?1 AND request_id = ?2')
    .bind(playerId, requestId)
    .first<Pick<DigRow, 'dig_id' | 'day' | 'lat' | 'lon'>>();
  return dig && { digId: dig.dig_id, day: dig.day, destination: { lat: dig.lat, lon: dig.lon } };
}

/** An id a browser may put on a request: long enough that two digs of one player never share it. */
export function readRequestId(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !/^[\w-]{16,64}$/.test(value)) throw new HttpError(400, 'bad_request');
  return value;
}

/**
 * Records the start of a dig. Where it comes out is worked out here, never
 * taken from the browser. The same request from the same player is the same
 * dig, however often it is sent.
 */
export async function startDig(playerId: number, origin: LatLon, requestId: string | null, ctx: Ctx): Promise<DigResponse> {
  const before = requestId && (await repeatedDig(playerId, requestId, ctx));
  if (before) return before;

  const who = String(playerId);
  if (!(await limits.take('digs', who, config.digsPer10Min, 600, ctx))) {
    throw new HttpError(429, 'rate_limited', { retryAfter: 600 });
  }
  if (!(await limits.take('digs-day', who, config.digsPerDay, 86_400, ctx))) {
    throw new HttpError(429, 'rate_limited', { retryAfter: 3600 });
  }

  const far = antipode(origin);
  const destination = readPoint(far.lat, far.lon); // Rounded, so no stray decimals.
  const digId = randomId(16);
  const day = dayOf(ctx.now());
  const [added] = await ctx.env.GAME.batch([
    ctx.env.GAME.prepare(
      `INSERT INTO digs (dig_id, player_id, day, started_at, lat, lon, request_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (player_id, request_id) WHERE request_id IS NOT NULL DO NOTHING RETURNING dig_id`,
    ).bind(digId, playerId, day, ctx.now().getTime(), destination.lat, destination.lon, requestId),
    // Counted only if this very request added the row.
    ctx.env.GAME.prepare(
      `UPDATE players SET digs = digs + 1, seen_day = ?2
        WHERE player_id = ?1 AND EXISTS (SELECT 1 FROM digs WHERE dig_id = ?3)`,
    ).bind(playerId, day, digId),
  ]);
  // Two copies of the request arrived together, and the other one was first.
  const first = added.results.length === 0 && requestId ? await repeatedDig(playerId, requestId, ctx) : null;
  return first ?? { digId, day, destination };
}

/** One of the player's own digs. Somebody else's looks the same as one that never was. */
export async function ownDig(playerId: number, digId: string, ctx: Ctx): Promise<DigRow> {
  const dig = await ctx.env.GAME.prepare(
    `SELECT dig_id, player_id, day, started_at, lat, lon, result, surface_answer, swim_answer
       FROM digs WHERE dig_id = ?1 AND player_id = ?2`,
  )
    .bind(digId, playerId)
    .first<DigRow>();
  if (!dig) throw new HttpError(404, 'not_found');
  return dig;
}

const STEPS = {
  surface: { at: 'surfaced_at', answer: 'surface_answer' },
  swim: { at: 'swam_at', answer: 'swim_answer' },
} as const;

/** How long one request may take over a step before another may try again. */
const LEASE_MS = 10_000;

/**
 * Runs a step of a dig once, however many times it is asked for. The first
 * answer is stored and given to everyone who asks, so a stamp is never counted
 * twice and "warmer" never turns into "same" on a retry.
 */
async function once<T>(dig: DigRow, step: keyof typeof STEPS, ctx: Ctx, work: () => Promise<{ answer: T; daily: DailyResult; extra?: D1PreparedStatement[] }>): Promise<T> {
  const { at, answer } = STEPS[step];
  const db = ctx.env.GAME;
  if (dig[answer]) return JSON.parse(dig[answer]) as T;

  const now = ctx.now().getTime();
  const mine = await db
    .prepare(
      `UPDATE digs SET ${at} = ?1 WHERE dig_id = ?2 AND ${answer} IS NULL AND (${at} IS NULL OR ${at} < ?3) RETURNING dig_id`,
    )
    .bind(now, dig.dig_id, now - LEASE_MS)
    .first();

  if (!mine) {
    // The same question is being answered right now, in another request.
    for (let i = 0; i < 15; i++) {
      const row = await db.prepare(`SELECT ${answer} AS answer FROM digs WHERE dig_id = ?1`).bind(dig.dig_id).first<{ answer: string | null }>();
      if (row?.answer) return JSON.parse(row.answer) as T;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new HttpError(503, 'busy', { retryAfter: 1 });
  }

  try {
    const done = await work();
    await db.batch([
      db.prepare(`UPDATE digs SET ${answer} = ?1, result = ?2 WHERE dig_id = ?3`).bind(JSON.stringify(done.answer), JSON.stringify(done.daily), dig.dig_id),
      ...(done.extra ?? []),
    ]);
    return done.answer;
  } catch (err) {
    await db.prepare(`UPDATE digs SET ${at} = NULL WHERE dig_id = ?1 AND ${answer} IS NULL`).bind(dig.dig_id).run();
    throw err;
  }
}

/** Two significant figures, and never less than the radius: near enough to play with, too coarse to give the spot away. */
export function shownKm(km: number, radiusKm: number): number {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(km, 1))) - 1);
  return Math.max(Math.round(km / step) * step, radiusKm);
}

const markFound = (dig: DigRow, ctx: Ctx) =>
  ctx.env.GAME.prepare(
    `INSERT INTO daily_players (day, player_id, found_dig, found_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (day, player_id) DO UPDATE SET found_dig = excluded.found_dig, found_at = excluded.found_at WHERE found_dig IS NULL`,
  ).bind(dig.day, dig.player_id, dig.dig_id, ctx.now().getTime());

/** What surfacing here says about the sticker of the day the dig began. */
async function judge(dig: DigRow, atSea: boolean, ctx: Ctx): Promise<{ daily: DailyResult; extra: D1PreparedStatement[] }> {
  const pick = await readyPick(dig.day, ctx);
  if (!pick) return { daily: { status: 'none' }, extra: [] };

  const mine = await ctx.env.GAME.prepare('SELECT last_distance_km, claimed_at FROM daily_players WHERE day = ?1 AND player_id = ?2')
    .bind(dig.day, dig.player_id)
    .first<{ last_distance_km: number | null; claimed_at: number | null }>();
  if (mine?.claimed_at) return { daily: { status: 'claimed' }, extra: [] };

  const km = distanceKm(dig, pick);
  const extra = [
    ctx.env.GAME.prepare('UPDATE digs SET distance_km = ?1 WHERE dig_id = ?2').bind(km, dig.dig_id),
    ctx.env.GAME.prepare(
      `INSERT INTO daily_players (day, player_id, last_distance_km) VALUES (?1, ?2, ?3)
       ON CONFLICT (day, player_id) DO UPDATE SET last_distance_km = excluded.last_distance_km`,
    ).bind(dig.day, dig.player_id, km),
  ];

  if (km <= pick.radiusKm) {
    // On an ocean day the sticker has washed ashore, so someone who surfaced
    // at sea has to swim for it. Someone who came up on an island is there already.
    if (pick.isOcean && atSea) return { daily: { status: 'ashore' }, extra };
    return {
      daily: { status: 'found', sticker: { image: artUrl(pick.artId), place: pick.place, day: pick.day } },
      extra: [...extra, markFound(dig, ctx)],
    };
  }

  // Judged by the rounded distances, the only ones the player sees: a trend
  // taken from the exact ones would let out more than the number does.
  const shown = shownKm(km, pick.radiusKm);
  const before = mine?.last_distance_km == null ? null : shownKm(mine.last_distance_km, pick.radiusKm);
  const trend = before === null ? 'first' : shown < before ? 'warmer' : shown > before ? 'colder' : 'same';
  return { daily: { status: 'missed', distanceKm: shown, trend }, extra };
}

/** The explorer comes up: a stamp, and word of the day's sticker. */
export async function surface(playerId: number, digId: string, ctx: Ctx): Promise<SurfaceResponse> {
  const dig = await ownDig(playerId, digId, ctx);
  if (!dig.surface_answer) {
    const age = ctx.now().getTime() - dig.started_at;
    if (age < rules.minDigMs) throw new HttpError(409, 'too_soon', { retryAfter: 1 });
    if (age > MAX_DIG_MS) throw new HttpError(409, 'wrong_state');
  }
  return once<SurfaceResponse>(dig, 'surface', ctx, async () => {
    // Only the name is needed here. The page asks for the words and the photo by itself.
    const { place } = await places.at(dig, ctx, { wait: false });
    const { daily, extra } = await judge(dig, place.isOcean, ctx);
    const { stamp, isNew } = await players.addStamp(playerId, place, dig.day, ctx, dig);
    extra.push(ctx.env.GAME.prepare('UPDATE digs SET place_id = ?1 WHERE dig_id = ?2').bind(place.placeId ?? null, digId));
    return { answer: { stamp, isNewStamp: isNew, daily }, daily, extra };
  });
}

/** From a dig that came up at sea, on to the nearest coast. */
export async function swim(playerId: number, digId: string, ctx: Ctx): Promise<SwimResponse> {
  const dig = await ownDig(playerId, digId, ctx);
  if (!dig.surface_answer) throw new HttpError(409, 'wrong_state');
  const surfaced = JSON.parse(dig.surface_answer) as SurfaceResponse;
  const coast = surfaced.stamp.isOcean ? await places.nearestCoast(dig, ctx) : null;
  if (!coast) throw new HttpError(409, 'wrong_state');

  const answer = await once<SurfaceResponse>(dig, 'swim', ctx, async () => {
    const { daily, extra } = await judgeSwim(dig, surfaced.daily, ctx);
    const { stamp, isNew } = await players.addStamp(playerId, coast.place, dig.day, ctx);
    return { answer: { stamp, isNewStamp: isNew, daily }, daily, extra };
  });
  return { ...coast, ...answer };
}

/** Swimming finds a sticker that washed ashore, and changes nothing else: only where the dig came out counts. */
async function judgeSwim(dig: DigRow, before: DailyResult, ctx: Ctx): Promise<{ daily: DailyResult; extra: D1PreparedStatement[] }> {
  if (before.status !== 'ashore') return { daily: before, extra: [] };
  const pick = await readyPick(dig.day, ctx);
  // The pick is measured again in case an admin has replaced it since the dig surfaced.
  if (!pick?.isOcean || distanceKm(dig, pick) > pick.radiusKm || !canStillPeel(dig.day, ctx)) {
    return { daily: { status: 'none' }, extra: [] };
  }
  // Peeled in the meantime, from another dig or on another device.
  const claimed = await ctx.env.GAME.prepare('SELECT 1 FROM daily_players WHERE day = ?1 AND player_id = ?2 AND claimed_at IS NOT NULL')
    .bind(dig.day, dig.player_id)
    .first();
  if (claimed) return { daily: { status: 'claimed' }, extra: [] };
  return {
    daily: { status: 'found', sticker: { image: artUrl(pick.artId), place: pick.place, day: pick.day } },
    extra: [markFound(dig, ctx)],
  };
}
