import { sticker as rules } from '../../config/sticker.js';
import type { Day, Hint } from '../../shared/contracts.js';
import type { LatLon } from '../../shared/types.js';
import { addDays } from '../http.js';
import type { Ctx } from '../modules.js';
import type { Choice, Used } from './pick.js';

/**
 * The secret table. Only the files in this folder read it, and nothing they
 * read may reach a browser or a log until the player has found the sticker or
 * the day is over.
 */

export interface Pick extends LatLon {
  day: Day;
  placeId: string;
  /** What the sticker says, and what is put in the passport. */
  place: string;
  country: string;
  isOcean: boolean;
  radiusKm: number;
  artId: string;
  hints: Hint[];
  createdAt: number;
  /** Why it was chosen, for the admin preview. */
  why: unknown;
}

interface Row {
  day: Day;
  place_id: string;
  place_name: string;
  country: string;
  is_ocean: number;
  lat: number;
  lon: number;
  radius_km: number;
  art_id: string;
  hints: string;
  created_at: number;
  why: string | null;
}

const COLUMNS = 'day, place_id, place_name, country, is_ocean, lat, lon, radius_km, art_id, hints, created_at, why';

const fromRow = (row: Row): Pick => ({
  day: row.day,
  placeId: row.place_id,
  place: row.place_name,
  country: row.country,
  isOcean: row.is_ocean === 1,
  lat: row.lat,
  lon: row.lon,
  radiusKm: row.radius_km,
  artId: row.art_id,
  hints: JSON.parse(row.hints) as Hint[],
  createdAt: row.created_at,
  why: row.why ? JSON.parse(row.why) : null,
});

/** The finished pick for a day, or null when there is none. */
export async function readyPick(day: Day, ctx: Ctx): Promise<Pick | null> {
  const row = await ctx.env.GAME.prepare(`SELECT ${COLUMNS} FROM daily WHERE day = ?1 AND status = 'ready'`)
    .bind(day)
    .first<Row>();
  return row && fromRow(row);
}

/** Which of these days have a finished pick. */
export async function readyDays(from: Day, to: Day, ctx: Ctx): Promise<Set<Day>> {
  const rows = await ctx.env.GAME.prepare(`SELECT day FROM daily WHERE day BETWEEN ?1 AND ?2 AND status = 'ready'`)
    .bind(from, to)
    .all<{ day: Day }>();
  return new Set(rows.results.map((row) => row.day));
}

/** Everything used or skipped close enough to matter when filling a day. */
export async function usedAround(day: Day, ctx: Ctx): Promise<Used[]> {
  const from = addDays(day, -rules.noRepeatDays);
  const to = addDays(day, rules.noRepeatDays);
  const rows = await ctx.env.GAME.prepare(
    `SELECT day, place_id AS placeId, subregion FROM daily WHERE day BETWEEN ?1 AND ?2 AND day <> ?3
     UNION ALL
     SELECT day, place_id, '' FROM daily_skips WHERE day BETWEEN ?1 AND ?2`,
  )
    .bind(from, to, day)
    .all<Used>();
  return rows.results;
}

/**
 * How long a half-made pick keeps its day to itself. Longer than Cloudflare
 * lets a job run (15 minutes), so only a job that died is ever overruled.
 */
const DRAFT_MS = 20 * 60_000;

/**
 * Takes a day for a place, before the slow work of writing its hints. False if
 * another copy of the job has the day already, or has meanwhile taken this
 * place or region for a nearby day. The checks and the insert are a single
 * statement, so two copies can never both succeed.
 */
export async function takeDay(day: Day, { candidate, regionGapDays, noRepeatDays }: Choice, artId: string, ctx: Ctx): Promise<boolean> {
  const db = ctx.env.GAME;
  const now = Date.now();
  await db.prepare(`DELETE FROM daily WHERE day = ?1 AND status = 'draft' AND created_at < ?2`).bind(day, now - DRAFT_MS).run();
  const taken = await db
    .prepare(
      `INSERT INTO daily (day, status, place_id, place_name, country, subregion, is_ocean, lat, lon, radius_km, art_id, hints, created_at)
       SELECT ?1, 'draft', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, '[]', ?11
        WHERE NOT EXISTS (SELECT 1 FROM daily WHERE place_id = ?2 AND day BETWEEN ?12 AND ?13)
          AND NOT EXISTS (SELECT 1 FROM daily WHERE subregion = ?5 AND day BETWEEN ?14 AND ?15)
       ON CONFLICT DO NOTHING
       RETURNING day`,
    )
    .bind(
      day,
      candidate.placeId,
      candidate.name,
      candidate.country,
      candidate.subregion,
      candidate.isOcean ? 1 : 0,
      candidate.lat,
      candidate.lon,
      rules.radiusKm,
      artId,
      now,
      addDays(day, -noRepeatDays),
      addDays(day, noRepeatDays),
      addDays(day, -regionGapDays),
      addDays(day, regionGapDays),
    )
    .first();
  return taken !== null;
}

/** Turns a draft into the day's pick. False if the draft was overruled in the meantime. */
export async function finishDay(day: Day, artId: string, hints: readonly Hint[], why: unknown, ctx: Ctx): Promise<boolean> {
  const done = await ctx.env.GAME.prepare(
    `UPDATE daily SET status = 'ready', hints = ?3, why = ?4 WHERE day = ?1 AND art_id = ?2 AND status = 'draft' RETURNING day`,
  )
    .bind(day, artId, JSON.stringify(hints), JSON.stringify(why))
    .first();
  return done !== null;
}

/**
 * Swaps a day's pick for another in one transaction. False if it was no longer
 * there to swap. Digs that missed the old place are cleared of their distances,
 * which would mislead a hunt for the new one, and its opened hints are closed.
 * A player who found the old sticker keeps it: their dig holds what they were shown.
 */
export async function replaceDay(old: Pick, reason: string, next: { choice: Choice; hints: readonly Hint[]; why: unknown }, artId: string, ctx: Ctx): Promise<boolean> {
  const { candidate } = next.choice;
  const db = ctx.env.GAME;
  const now = Date.now();
  // Every statement after the first depends on it: with the old pick gone, none of them do anything.
  const [swapped] = await db.batch([
    db
      .prepare(
        `UPDATE daily SET place_id = ?3, place_name = ?4, country = ?5, subregion = ?6, is_ocean = ?7, lat = ?8, lon = ?9,
                radius_km = ?10, art_id = ?11, hints = ?12, why = ?13, created_at = ?14
          WHERE day = ?1 AND art_id = ?2 RETURNING day`,
      )
      .bind(
        old.day,
        old.artId,
        candidate.placeId,
        candidate.name,
        candidate.country,
        candidate.subregion,
        candidate.isOcean ? 1 : 0,
        candidate.lat,
        candidate.lon,
        rules.radiusKm,
        artId,
        JSON.stringify(next.hints),
        JSON.stringify(next.why),
        now,
      ),
    db
      .prepare(
        `INSERT INTO daily_skips (day, place_id, reason, skipped_at)
         SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM daily WHERE day = ?1 AND art_id = ?5)
         ON CONFLICT (day, place_id) DO UPDATE SET reason = excluded.reason, skipped_at = excluded.skipped_at`,
      )
      .bind(old.day, old.placeId, reason, now, artId),
    db
      .prepare(
        `UPDATE digs SET result = '{"status":"none"}', distance_km = NULL
          WHERE day = ?1 AND result LIKE '{"status":"missed"%' AND EXISTS (SELECT 1 FROM daily WHERE day = ?1 AND art_id = ?2)`,
      )
      .bind(old.day, artId),
    db
      .prepare(
        `UPDATE daily_players SET hints = 0, last_distance_km = NULL
          WHERE day = ?1 AND EXISTS (SELECT 1 FROM daily WHERE day = ?1 AND art_id = ?2)`,
      )
      .bind(old.day, artId),
  ]);
  return swapped.results.length > 0;
}

/** Gives a day back when its place did not work out. */
export async function dropDraft(day: Day, artId: string, ctx: Ctx): Promise<void> {
  await ctx.env.GAME.prepare(`DELETE FROM daily WHERE day = ?1 AND art_id = ?2 AND status = 'draft'`).bind(day, artId).run();
}
