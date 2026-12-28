import type {
  ClaimResponse,
  DailyResponse,
  DailyResult,
  Hint,
  HintLevel,
  MyDailyResponse,
} from '../../shared/contracts.js';
import { addDays, dayOf, HttpError } from '../http.js';
import type { Ctx } from '../modules.js';
import { players } from '../players.js';
import { canStillPeel, daysToPeel, ownDig } from './digs.js';
import { readyPick } from './picks.js';
import { fillForDevelopment } from './reserve.js';

/** What everybody may know about today: that there is a sticker, when it goes, and where yesterday's was. */
export async function daily(ctx: Ctx): Promise<{ body: DailyResponse; maxAgeSeconds: number }> {
  const now = ctx.now();
  const day = dayOf(now);
  const midnight = Date.parse(`${addDays(day, 1)}T00:00:00Z`);

  let today = await readyPick(day, ctx);
  if (!today && ctx.env.ENVIRONMENT === 'development') {
    // Finished even if the page is closed or reloaded: a half-made day would block the next try for 20 minutes.
    const filling = fillForDevelopment(ctx);
    ctx.waitUntil(filling);
    await filling;
    today = await readyPick(day, ctx);
  }
  const before = await readyPick(addDays(day, -1), ctx);

  return {
    body: {
      day,
      live: today !== null,
      endsAt: new Date(midnight).toISOString(),
      yesterday: before && { day: before.day, place: before.place, country: before.country },
    },
    // Never kept past midnight, or a stored copy would go on offering a sticker that has gone.
    maxAgeSeconds: Math.max(0, Math.min(60, Math.floor((midnight - now.getTime()) / 1000))),
  };
}

const bitOf = (level: HintLevel) => 1 << (level - 1);

interface Progress {
  hints: number;
  found_dig: string | null;
  claimed_at: number | null;
}

const progressOf = (playerId: number, day: string, ctx: Ctx) =>
  ctx.env.GAME.prepare('SELECT hints, found_dig, claimed_at FROM daily_players WHERE day = ?1 AND player_id = ?2')
    .bind(day, playerId)
    .first<Progress>();

/**
 * Every sticker this player found and can still peel, newest first, so that
 * none is lost with the browser that found it. Each comes from its dig's stored
 * answer: it is the sticker they were shown.
 */
async function unpeeled(playerId: number, ctx: Ctx): Promise<MyDailyResponse['unpeeled']> {
  const days = daysToPeel(ctx);
  const { results } = await ctx.env.GAME.prepare(
    `SELECT digs.dig_id AS digId, digs.result FROM daily_players
       JOIN digs ON digs.dig_id = daily_players.found_dig AND digs.player_id = daily_players.player_id
      WHERE daily_players.player_id = ?1 AND daily_players.claimed_at IS NULL AND daily_players.day IN (${days.map((_, i) => `?${i + 2}`).join(', ')})
      ORDER BY daily_players.day DESC`,
  )
    .bind(playerId, ...days)
    .all<{ digId: string; result: string }>();
  return results.flatMap(({ digId, result }) => {
    const daily = JSON.parse(result) as DailyResult;
    return daily.status === 'found' ? [{ digId, sticker: daily.sticker }] : [];
  });
}

/** The player's own day so far, and what they have still to peel. */
export async function myDaily(playerId: number, ctx: Ctx): Promise<MyDailyResponse> {
  const day = dayOf(ctx.now());
  const [pick, progress, waiting, digs] = await Promise.all([
    readyPick(day, ctx),
    progressOf(playerId, day, ctx),
    unpeeled(playerId, ctx),
    ctx.env.GAME.prepare(
      `SELECT lat, lon, result FROM digs
        WHERE player_id = ?1 AND day = ?2 AND result LIKE '{"status":"missed"%'
        ORDER BY started_at DESC LIMIT 20`,
    )
      .bind(playerId, day)
      .all<{ lat: number; lon: number; result: string }>(),
  ]);
  return {
    day,
    hints: pick?.hints.filter((hint) => (progress?.hints ?? 0) & bitOf(hint.level)) ?? [],
    misses: digs.results.map(({ lat, lon, result }) => ({
      surfacedAt: { lat, lon },
      distanceKm: (JSON.parse(result) as Extract<DailyResult, { status: 'missed' }>).distanceKm,
    })),
    foundWith: progress?.found_dig ?? null,
    claimed: Boolean(progress?.claimed_at),
    unpeeled: waiting,
  };
}

/** The hint that must already be open. One, two and three go in order; four, about where to dig from, only needs one. */
const NEEDS: Record<HintLevel, HintLevel | null> = { 1: null, 2: 1, 3: 2, 4: 1 };

/**
 * Opens one of today's hints. `create` makes a player for somebody who has
 * none yet; it is called only once it is certain that a hint will be given.
 */
export async function openHint(level: unknown, known: number | null, create: () => Promise<number>, ctx: Ctx): Promise<Hint> {
  if (level !== 1 && level !== 2 && level !== 3 && level !== 4) throw new HttpError(400, 'bad_request');
  const day = dayOf(ctx.now());
  const hint = (await readyPick(day, ctx))?.hints.find((one) => one.level === level);
  const opened = known === null ? 0 : ((await progressOf(known, day, ctx))?.hints ?? 0);
  const needed = NEEDS[level];
  if (!hint || (needed && !(opened & bitOf(needed)))) throw new HttpError(409, 'not_offered');

  if (!(opened & bitOf(level))) {
    const playerId = known ?? (await create());
    await ctx.env.GAME.prepare(
      `INSERT INTO daily_players (day, player_id, hints) VALUES (?1, ?2, ?3)
       ON CONFLICT (day, player_id) DO UPDATE SET hints = hints | excluded.hints`,
    )
      .bind(day, playerId, bitOf(level))
      .run();
  }
  return hint;
}

/**
 * Peels a sticker that one of the player's digs found. What it says comes from
 * the dig's stored answer, so it is the sticker they were shown, even if an
 * admin has changed the day since.
 */
export async function claim(playerId: number, digId: unknown, ctx: Ctx): Promise<ClaimResponse> {
  if (typeof digId !== 'string' || !digId) throw new HttpError(400, 'bad_request');
  const dig = await ownDig(playerId, digId, ctx);
  const result = dig.result ? (JSON.parse(dig.result) as DailyResult) : null;
  if (result?.status !== 'found') throw new HttpError(409, 'wrong_state');

  const before = await progressOf(playerId, dig.day, ctx);
  if (!before?.claimed_at) {
    if (!canStillPeel(dig.day, ctx)) throw new HttpError(409, 'wrong_state');
    // One statement, so two tabs cannot both take it. Whichever loses is given the same sticker below.
    await ctx.env.GAME.prepare(
      `UPDATE daily_players SET claimed_at = ?1
        WHERE day = ?2 AND player_id = ?3 AND found_dig IS NOT NULL AND claimed_at IS NULL`,
    )
      .bind(ctx.now().getTime(), dig.day, playerId)
      .run();
  }

  const mine = await ctx.env.GAME.prepare(
    'SELECT found_at FROM daily_players WHERE day = ?1 AND player_id = ?2 AND claimed_at IS NOT NULL',
  )
    .bind(dig.day, playerId)
    .first<{ found_at: number }>();
  if (!mine) throw new HttpError(409, 'wrong_state');
  // Safe to repeat: the passport keeps one sticker per day.
  const sticker = await players.addDailySticker(
    playerId,
    { day: dig.day, place: result.sticker.place, image: result.sticker.image, foundAt: new Date(mine.found_at) },
    ctx,
  );
  return { sticker };
}
