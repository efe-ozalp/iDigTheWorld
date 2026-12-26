import { OCEAN_FALLBACK, type Photo } from '../../shared/pictures.js';
import { HttpError } from '../http.js';
import type { Ctx } from '../modules.js';
import { lookAgain } from './details.js';
import { type PlaceRow, readDetails, readPlace, storedDetails } from './rows.js';

/**
 * Taking a text or a photo off the pages, for good, and putting it back. The
 * texts stay in their tables: what is hidden is decided whenever they are read.
 */

/** What a place shows now, and what has been taken off it. */
export interface PlaceTakedown {
  placeId: string;
  name: string;
  textHidden: boolean;
  summary: string;
  photo: Photo | null;
  /** The file pages of the photos banned from here, newest first. */
  bannedPhotos: string[];
}

const rowOf = async (placeId: string, ctx: Ctx): Promise<PlaceRow> => {
  const row = await readPlace(ctx.env.CONTENT, placeId);
  if (!row) throw new HttpError(404, 'not_found');
  return row;
};

export async function takedownState(placeId: string, ctx: Ctx): Promise<PlaceTakedown> {
  const row = await rowOf(placeId, ctx);
  const { results } = await ctx.env.CONTENT.prepare('SELECT page_url FROM banned_photos WHERE place_id = ?1 ORDER BY banned_at DESC')
    .bind(placeId)
    .all<{ page_url: string }>();
  const { summary = '', photo = null } = readDetails(row) ?? {};
  return { placeId, name: row.name, textHidden: !!row.text_hidden, summary, photo, bannedPhotos: results.map((r) => r.page_url) };
}

export async function hideText(placeId: string, ctx: Ctx): Promise<void> {
  const db = ctx.env.CONTENT;
  const row = await rowOf(placeId, ctx);
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO hidden_texts (place_id, hidden_at) VALUES (?1, ?2)').bind(placeId, ctx.now().getTime()),
    // Villages that had borrowed these words look for others.
    db
      .prepare(
        `UPDATE places SET details = NULL, fetched_at = NULL, rest_until = NULL
          WHERE place_id <> ?1 AND (area = ?1 OR 'land:' || cc = ?1) AND json_extract(details, '$.summaryUrl') = ?2`,
      )
      .bind(placeId, storedDetails(row)?.summaryUrl || '-'),
  ]);
}

export async function showText(placeId: string, ctx: Ctx): Promise<void> {
  await rowOf(placeId, ctx);
  await ctx.env.CONTENT.prepare('DELETE FROM hidden_texts WHERE place_id = ?1').bind(placeId).run();
}

/** Bans the photo a place shows now, and looks for another. */
export async function banPhoto(placeId: string, ctx: Ctx): Promise<void> {
  const db = ctx.env.CONTENT;
  const photo = readDetails(await rowOf(placeId, ctx))?.photo;
  // The bundled view of the ocean is ours, and there is nothing to replace it with.
  if (!photo || photo.pageUrl === OCEAN_FALLBACK.pageUrl) throw new HttpError(409, 'wrong_state');
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO banned_photos (page_url, place_id, banned_at) VALUES (?1, ?2, ?3)').bind(photo.pageUrl, placeId, ctx.now().getTime()),
    db.prepare(`UPDATE places SET fetched_at = NULL, rest_until = NULL WHERE json_extract(details, '$.photo.pageUrl') = ?1`).bind(photo.pageUrl),
    // The weekly job takes the longest unchecked first.
    db.prepare('UPDATE candidates SET checked_at = 0 WHERE photo_page_url = ?1').bind(photo.pageUrl),
  ]);
  await lookAgain(placeId, ctx);
  const found = readDetails(await rowOf(placeId, ctx))?.photo;
  if (!found) return;
  await db
    .prepare('UPDATE candidates SET photo_url = ?3, photo_credit = ?4, photo_page_url = ?5 WHERE place_id = ?1 AND photo_page_url = ?2')
    .bind(placeId, photo.pageUrl, found.url, found.credit, found.pageUrl)
    .run();
}

/** Lifts the bans made at a place: one, or all of them. */
export async function allowPhoto(placeId: string, pageUrl: string | null, ctx: Ctx): Promise<void> {
  const db = ctx.env.CONTENT;
  await rowOf(placeId, ctx);
  const { results } = await db
    .prepare('DELETE FROM banned_photos WHERE place_id = ?1 AND (?2 IS NULL OR page_url = ?2) RETURNING page_url')
    .bind(placeId, pageUrl)
    .all();
  if (results.length === 0) throw new HttpError(409, 'wrong_state');
  await db.prepare('UPDATE places SET fetched_at = NULL, rest_until = NULL WHERE place_id = ?1').bind(placeId).run();
  await lookAgain(placeId, ctx);
}
